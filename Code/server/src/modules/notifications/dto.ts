import { IsArray, IsInt, IsOptional, IsString, IsUrl } from 'class-validator';

export class MarkReadDto {
  @IsOptional() @IsArray() @IsInt({ each: true }) ids?: number[];
}

export class PushSubscriptionDto {
  @IsUrl({ protocols: ['https'], require_protocol: true }) endpoint: string;
  @IsString() p256dh: string;
  @IsString() auth: string;
}

export class PushUnsubscribeDto {
  @IsString() endpoint: string;
}
