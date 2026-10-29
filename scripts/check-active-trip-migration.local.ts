/** Local disposable-container check only. Never imports application DB configuration. */
import { execFileSync } from 'child_process';
import { AddActiveTripOperations1792972800000 } from '../src/core/database/migrations/1792972800000-AddActiveTripOperations';
const container='routeshare-active-migration-check-20261023';
function sql(statement:string,values:unknown[]=[]):string {
 for(let i=values.length;i>0;i--)statement=statement.replace(new RegExp('\\$'+i+'(?![0-9])','g'),"'"+String(values[i-1]).replace(/'/g,"''")+"'");
 return execFileSync('docker',['exec',container,'psql','-U','postgres','-d','active_trip_check','-v','ON_ERROR_STOP=1','-At','-c',statement],{encoding:'utf8'}).trim();
}
async function main(){
 sql(`CREATE TABLE trips(id uuid PRIMARY KEY,driver_id uuid,status varchar);
 CREATE TABLE bookings(id uuid PRIMARY KEY,rejection_reason_code varchar CONSTRAINT bookings_rejection_reason_code_check CHECK(rejection_reason_code IS NULL OR rejection_reason_code IN ('DRIVER_DECLINED','SEATS_UNAVAILABLE')));
 CREATE TABLE system_settings(setting_key text PRIMARY KEY,setting_value text);
 INSERT INTO trips VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','PUBLISHED');
 INSERT INTO system_settings VALUES('active.upload_seconds','10');`);
 const runner={query:async(statement:string,values:unknown[]=[])=>{const result=sql(statement,values);return statement.startsWith('SELECT EXISTS')?[{present:result==='t'}]:[];}};
 const migration=new AddActiveTripOperations1792972800000();await migration.up(runner as never);
 if(sql(`SELECT status FROM trips`)!=='PUBLISHED')throw new Error('Legacy trip changed');
 if(sql(`SELECT setting_value FROM system_settings WHERE setting_key='active.upload_seconds'`)!=='10')throw new Error('Admin value overwritten');
 sql(`INSERT INTO bookings(id,rejection_reason_code) VALUES('00000000-0000-4000-8000-000000000003','PICKUP_PASSED')`);
 let blocked=false;try{await migration.down(runner as never);}catch{blocked=true;}
 if(!blocked)throw new Error('Unsafe downgrade allowed');
 sql('DELETE FROM bookings');await migration.down(runner as never);
 console.log('PASS: additive migration, legacy data, admin seeds, rejection constraint and safe downgrade');
}
main().catch(()=>{console.error('Local active-trip migration check failed');process.exitCode=1;});
