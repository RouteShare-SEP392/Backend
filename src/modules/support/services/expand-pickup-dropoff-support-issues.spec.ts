import type { QueryRunner } from "typeorm";
import { ExpandPickupDropoffSupportIssues1795161612000 } from "../../../core/database/migrations/1795161612000-ExpandPickupDropoffSupportIssues";

it("adds distinct pickup issues for both roles without requiring boarding", async () => {
  const query = jest.fn();
  const migration = new ExpandPickupDropoffSupportIssues1795161612000();
  await migration.up({ query } as unknown as QueryRunner);

  expect(query).toHaveBeenCalledTimes(3);
  for (const [sql] of query.mock.calls) {
    expect(sql).toContain("'BOTH', 'CONFIRMED_HISTORY', true, false");
  }
  expect(query.mock.calls.map(([, values]) => values[0])).toEqual([
    "wrong_pickup",
    "pickup_delay",
    "pickup_contact_failed",
  ]);
});
