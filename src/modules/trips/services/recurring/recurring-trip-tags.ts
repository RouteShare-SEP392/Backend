import type { DataSource, EntityManager } from 'typeorm';
import type { Trip } from '../../entities/trip.entity';
export async function attachRecurringTripTags(db:Pick<DataSource|EntityManager,'query'>,trips:Trip[]):Promise<void> {
  if(!trips.length)return;
  const rows:Array<{trip_id:string;occurrence_id:string;template_id:string}>=await db.query(`WITH association AS (
    SELECT o.current_trip_id AS trip_id,o.id AS occurrence_id,o.template_id,0 AS rank FROM recurring_trip_occurrences o WHERE o.current_trip_id=ANY($1::uuid[])
    UNION ALL SELECT c.trip_id,o.id,o.template_id,1 AS rank FROM trip_changes c JOIN recurring_trip_occurrences o
      ON o.template_id::text=c.before_values#>>'{recurring,templateId}' AND o.local_date::text=c.before_values#>>'{recurring,localDate}'
      WHERE c.trip_id=ANY($1::uuid[]))
    SELECT DISTINCT ON(trip_id) trip_id,occurrence_id,template_id FROM association ORDER BY trip_id,rank,occurrence_id`,[trips.map(t=>t.id)]);
  const byId=new Map(rows.map(row=>[row.trip_id,row]));
  for(const trip of trips) {const row=byId.get(trip.id);trip.recurringTemplateId=row?.template_id??null;trip.recurringOccurrenceId=row?.occurrence_id??null;}
}
