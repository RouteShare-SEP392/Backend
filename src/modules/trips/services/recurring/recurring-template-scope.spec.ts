import { projectTemplateScope } from './recurring-template-scope';
import { templateRouteFingerprint } from '../../engines/recurring-template-scope.engine';
import { BookingPointPolicy } from '../../enums/booking-point-policy.enum';

const origin={latitude:10,longitude:106};
const mid={latitude:10.2,longitude:106,allowsPickup:true,allowsDropoff:false};
const destination={latitude:10.5,longitude:106};
function template(policy?:BookingPointPolicy){
  return {prepared:{input:{origin,destination,waypoints:[{...mid}],bookingPointPolicy:policy},route:{legs:[{points:[origin,mid]},{points:[mid,destination]}]}}};
}
it('binds recurring pickup to the outgoing leg and enforces direction and permissions',async()=>{
  const t=template(BookingPointPolicy.PUBLISHED_STOPS_V1);
  const resolve=(pickup:typeof origin,dropoff:typeof origin)=>projectTemplateScope({} as never,t as never,{pickup,dropoff} as never,1000);
  expect(await resolve(mid,destination)).toEqual({pickup:{legIndex:1,fraction:'0.000000000'},dropoff:{legIndex:1,fraction:'1.000000000'}});
  await expect(resolve(origin,mid)).rejects.toThrow();
  await expect(resolve(destination,origin)).rejects.toThrow();
  await expect(resolve({...mid,latitude:10.21},destination)).rejects.toThrow();
});
it('preserves legacy consent and detects changes to published permissions',()=>{
 const hash=(t:ReturnType<typeof template>)=>templateRouteFingerprint(t as never);
 expect(hash(template())).toBe(hash(template(BookingPointPolicy.ALONG_ROUTE_V1)));
 const published=template(BookingPointPolicy.PUBLISHED_STOPS_V1);
 const before=hash(published);
 expect(before).not.toBe(hash(template()));
 published.prepared.input.waypoints[0].allowsDropoff=true;
 expect(hash(published)).not.toBe(before);
});

it('requires renewed consent and exact endpoints for full-route trips', async () => {
  const fixed=template(BookingPointPolicy.ENDPOINTS_ONLY_V1);
  fixed.prepared.input.waypoints=[];
  expect(templateRouteFingerprint(fixed as never)).not.toBe(templateRouteFingerprint(template() as never));
  const project=(pickup:typeof origin)=>projectTemplateScope({} as never,fixed as never,{pickup,dropoff:destination} as never,1000);
  await expect(project(origin)).resolves.toMatchObject({pickup:{fraction:'0.000000000'},dropoff:{fraction:'1.000000000'}});
  await expect(project(mid)).rejects.toThrow();
});
