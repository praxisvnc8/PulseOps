import cron, { ScheduledTask } from 'node-cron';
import { logger } from '../config/logger';
import {
  executeMonitorCheck,
  findDueMonitors,
  releaseAllOwnedLocks,
  waitForActiveChecks,
} from '../services/monitoringService';

export interface SchedulerOptions {
  tickSeconds: number;
  maxConcurrentChecks: number;
}

class MonitoringScheduler {
  private task: ScheduledTask | null = null;
  private isTicking = false;
  private stopped = true;
  private maxConcurrentChecks = 5;
  private tickSeconds = 5;
  private readonly inFlightMonitorIds = new Set<string>();

  start(options: SchedulerOptions): void {
    if (this.task) {
      return;
    }

    this.tickSeconds = options.tickSeconds;
    this.maxConcurrentChecks = options.maxConcurrentChecks;
    this.stopped = false;

    const cronExpression =
      this.tickSeconds >= 60 ? '0 * * * * *' : `*/${this.tickSeconds} * * * * *`;

    this.task = cron.schedule(cronExpression, () => {
      void this.tickOnce();
    });

    logger.info(
      { cronExpression, maxConcurrentChecks: this.maxConcurrentChecks },
      'Monitoring scheduler started',
    );

    // Trigger an immediate initial tick on startup
    void this.tickOnce();
  }

  /**
   * Triggers a non-blocking tick so newly created or resumed monitors are checked promptly.
   */
  nudge(): void {
    if (this.stopped) {
      return;
    }
    setImmediate(() => {
      void this.tickOnce();
    });
  }

  async tickOnce(): Promise<void> {
    if (this.stopped || this.isTicking) {
      return;
    }

    const availableSlots = this.maxConcurrentChecks - this.inFlightMonitorIds.size;
    if (availableSlots <= 0) {
      return;
    }

    this.isTicking = true;
    try {
      const dueIds = await findDueMonitors(availableSlots);
      for (const monitorId of dueIds) {
        if (this.stopped || this.inFlightMonitorIds.size >= this.maxConcurrentChecks) {
          break;
        }
        if (this.inFlightMonitorIds.has(monitorId)) {
          continue;
        }
        this.inFlightMonitorIds.add(monitorId);
        void executeMonitorCheck(monitorId, 'AUTO')
          .catch((err) => {
            logger.error({ err, monitorId }, 'Scheduled monitor check failed');
          })
          .finally(() => {
            this.inFlightMonitorIds.delete(monitorId);
          });
      }
    } catch (err) {
      logger.error({ err }, 'Scheduler tick failed while querying due monitors');
    } finally {
      this.isTicking = false;
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.task) {
      this.task.stop();
      this.task = null;
    }
    await waitForActiveChecks(5000);
    await releaseAllOwnedLocks();
    logger.info('Monitoring scheduler stopped');
  }
}

export const monitoringScheduler = new MonitoringScheduler();
