import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { TripStatus } from '../enums/trip-status.enum';
@ObjectType()
export class PublicRecurringTemplateView {
  @Field(()=>ID) id:string;
  @Field(()=>Int) version:number;
  @Field(()=>[Int]) weekdays:number[];
  @Field() localTime:string;
  @Field() originName:string;
  @Field() destinationName:string;
  @Field() costPerKm:string;
  @Field(()=>Int) totalSeatsOffered:number;
  @Field() vehicleType:string;
  @Field() registrationStatus: string;
}
@ObjectType()
export class RecurringCalendarOccurrenceView {
  @Field(()=>ID) id:string;
  @Field() localDate:string;
  @Field(()=>ID) tripId:string;
  @Field(()=>TripStatus) status:TripStatus;
  @Field(()=>Date) departureTime:Date;
  @Field(()=>Date) estimatedArrivalTime:Date;
  @Field(()=>Int) totalSeatsOffered:number;
  @Field() canBook:boolean;
  @Field(()=>Date) publishedAt:Date;
}
@ObjectType()
export class RecurringCalendarPage {
  @Field(()=>PublicRecurringTemplateView) template:PublicRecurringTemplateView;
  @Field(()=>[RecurringCalendarOccurrenceView]) items:RecurringCalendarOccurrenceView[];
  @Field() hasNextPage:boolean;
  @Field({nullable:true}) endCursor?:string;
}
