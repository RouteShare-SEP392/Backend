jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => {} }));
import { TripLifecycleSchedulerService } from "./trip-lifecycle-scheduler.service";

describe("lifecycle scheduling with BullMQ option validation", () => {
  it.each([undefined, 2])(
    "enqueues revision %s using IDs accepted by the installed BullMQ",
    async (revision) => {
      const { Job } = jest.requireActual("bullmq");
      const queue = {
        add: jest.fn(async (name, data, opts) => {
          const job = new Job(
            {
              qualifiedName: "bull:test",
              toKey: (key: string) => key,
              opts: {},
              createBackend: () => ({}),
            },
            name,
            data,
            opts,
          );
          job.validateOptions({ data: JSON.stringify(data) });
          return job;
        }),
      };
      const service = new TripLifecycleSchedulerService(
        {} as any,
        queue as any,
      );
      await (service as any).scheduleTripLifecycleJobs(
        {
          id: "trip-123",
          revision,
          departureTime: new Date(Date.now() + 3600000),
        },
        "driver",
      );
      expect(queue.add).toHaveBeenCalledTimes(2);
      expect(queue.add.mock.calls.map((call) => call[2].jobId)).toEqual([
        `reminder-trip-123${revision ? "-v" + revision : ""}`,
        `no-show-trip-123${revision ? "-v" + revision : ""}`,
      ]);
    },
  );
});
