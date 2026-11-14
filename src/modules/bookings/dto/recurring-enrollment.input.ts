import { Field, ID, InputType, Int } from '@nestjs/graphql';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum, IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { LatLngInput } from '../../maps/dto/lat-lng.input';
import { EnrollmentMode } from '../recurring/recurring-enrollment.types';

@InputType()
export class RecurringEnrollmentScopeInput {
  @Field(()=>[Int]) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ArrayUnique() @IsInt({each:true}) @Min(0,{each:true}) @Max(6,{each:true}) weekdays:number[];
  @Field(()=>Int) @IsInt() @Min(1) @Max(4) seatsBooked:number;
  @Field(()=>LatLngInput) @ValidateNested() @Type(()=>LatLngInput) pickup:LatLngInput;
  @Field(()=>LatLngInput) @ValidateNested() @Type(()=>LatLngInput) dropoff:LatLngInput;
  @Field() @IsString() @MinLength(1) pickupLabel:string;
  @Field() @IsString() @MinLength(1) dropoffLabel:string;
  @Field() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/,{message:'Giờ đón phải theo định dạng HH:mm.'}) pickupWindowStart:string;
  @Field() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/,{message:'Giờ đón phải theo định dạng HH:mm.'}) pickupWindowEnd:string;
  @Field() @Matches(/^\d+(?:\.\d{1,2})?$/,{message:'Đơn giá tối đa không hợp lệ.'}) maxCostPerKm:string;
}
@InputType()
export class EnrollmentMutationInput {
  @Field(()=>ID) @IsUUID() enrollmentId:string;
  @Field() @IsUUID() clientRequestId:string;
  @Field(()=>Int) @IsInt() @Min(1) expectedVersion:number;
}
@InputType()
export class RequestRecurringEnrollmentInput {
  @Field(()=>Int,{nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsInt() @Min(1) expectedEnrollmentVersion?:number;
  @Field(()=>ID) @IsUUID() templateId:string;
  @Field() @IsUUID() clientRequestId:string;
  @Field(()=>Int) @IsInt() @Min(1) expectedVersion:number;
  @Field(()=>EnrollmentMode) @IsEnum(EnrollmentMode) mode:EnrollmentMode;
  @Field(()=>RecurringEnrollmentScopeInput) @ValidateNested() @Type(()=>RecurringEnrollmentScopeInput) scope:RecurringEnrollmentScopeInput;
}
@InputType()
export class RejectRecurringEnrollmentInput extends EnrollmentMutationInput {
  @Field({nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(200) explanation?:string;
}
@InputType()
export class ChangeRecurringEnrollmentModeInput extends EnrollmentMutationInput {
  @Field(()=>EnrollmentMode) @IsEnum(EnrollmentMode) mode:EnrollmentMode;
}
@InputType()
export class RenewRecurringConsentInput extends EnrollmentMutationInput {
  @Field(()=>RecurringEnrollmentScopeInput) @ValidateNested() @Type(()=>RecurringEnrollmentScopeInput) scope:RecurringEnrollmentScopeInput;
}
@InputType()
export class RecurringInvitationActionInput extends EnrollmentMutationInput {
  @Field(()=>ID) @IsUUID() occurrenceId:string;
}
@InputType()
export class SkipRecurringDatesInput extends EnrollmentMutationInput {
  @Field() @Matches(/^\d{4}-\d{2}-\d{2}$/) fromLocalDate:string;
  @Field() @Matches(/^\d{4}-\d{2}-\d{2}$/) throughLocalDate:string;
}
@InputType()
export class CancelRecurringBookingsInput {
  @Field(()=>ID) @IsUUID() enrollmentId:string;
  @Field() @IsUUID() clientRequestId:string;
  @Field(()=>ID) @IsUUID() previewToken:string;
  @Field(()=>[ID]) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsUUID(undefined,{each:true}) bookingIds:string[];
}

@InputType()
export class UpdateRecurringWeekdaysInput extends EnrollmentMutationInput {
  @Field(()=>[Int]) @IsArray() @IsInt({each:true}) weekdays:number[];
}
