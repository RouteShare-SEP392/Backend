import { DataSource } from 'typeorm';
import { RouteProximityService } from '../src/modules/maps/services/route-proximity.service';
const db=new DataSource({type:'postgres',host:'127.0.0.1',port:55439,username:'postgres',password:'routeshare-local-test',database:'routeshare_test'});
let service:RouteProximityService;
beforeAll(async()=>{await db.initialize();service=new RouteProximityService(db);});
afterAll(async()=>{if(db.isInitialized)await db.destroy();});
const line={type:'LineString' as const,coordinates:[[106,10],[107,10]]};
it('measures to the segment interior rather than its vertices',async()=>{
 await expect(service.validateWaypoints(line,[{latitude:10.0003,longitude:106.5}],1000)).resolves.toBeUndefined();
});
it('accepts the inclusive boundary and rejects outside',async()=>{
 const route={type:'LineString' as const,coordinates:[[106,10],[106,11]]};
 const [row]=await db.query(`SELECT ST_AsGeoJSON(ST_Project(ST_SetSRID(ST_MakePoint(106,10),4326)::geography,1000,pi())::geometry)::json AS inside, ST_AsGeoJSON(ST_Project(ST_SetSRID(ST_MakePoint(106,10),4326)::geography,1001,pi())::geometry)::json AS outside`);
 const point=(g:any)=>({longitude:g.coordinates[0],latitude:g.coordinates[1]});
 await expect(service.validateWaypoints(route,[point(row.inside)],1000)).resolves.toBeUndefined();
 await expect(service.validateWaypoints(route,[point(row.outside)],1000)).rejects.toThrow('Điểm dừng 1');
});
it('produces geographic allowed area for the actual radius',async()=>{
 const area=JSON.parse(await service.buildAllowedArea(line,1000));
 expect(['Polygon','MultiPolygon']).toContain(area.geometry.type);
 const [row]=await db.query('SELECT ST_Covers(ST_SetSRID(ST_GeomFromGeoJSON($1),4326),ST_SetSRID(ST_MakePoint(106.5,10.0003),4326)) AS inside',[JSON.stringify(area.geometry)]);
 expect(row.inside).toBe(true);
});
