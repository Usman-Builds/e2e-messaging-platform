import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
} from 'class-validator';

/**
 * The push services browsers use. The server posts to whatever address it is
 * given, so anything else could point it at a private or third-party host.
 */
export const PUSH_HOSTS =
  /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;

export class MarkReadDto {
  @IsOptional() @IsArray() @IsInt({ each: true }) ids?: number[];
}

export class PushSubscriptionDto {
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @Matches(PUSH_HOSTS, { message: 'endpoint is not a known push service' })
  endpoint: string;
  @IsString() p256dh: string;
  @IsString() auth: string;
}

export class PushUnsubscribeDto {
  @IsString() endpoint: string;
}
