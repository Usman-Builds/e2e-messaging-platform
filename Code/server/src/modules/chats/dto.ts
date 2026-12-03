import { MessageType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBase64,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class EncryptedPayloadDto {
  @IsBase64() @MaxLength(90_000) ciphertext: string;
  @IsBase64() @MaxLength(32) iv: string;
  @IsInt() @Min(1) keyVersion: number;
}

export class SendMessageDto extends EncryptedPayloadDto {
  @IsOptional() @IsEnum(MessageType) type?: MessageType;
  @IsOptional() @IsInt() replyToId?: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  mediaIds?: string[];
}

export class ScheduleMessageDto extends SendMessageDto {
  @IsDateString() scheduledFor: string;
}

export class ForwardTargetDto extends SendMessageDto {
  @IsInt() chatId: number;
}

export class ForwardDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ForwardTargetDto)
  targets: ForwardTargetDto[];
}

export class ReactionDto {
  @IsString() @MinLength(1) @MaxLength(16) emoji: string;
}

export class OpenChatDto {
  @IsInt() userId: number;
}

export class ArchiveDto {
  @IsOptional() @IsBoolean() archived?: boolean;
}

export class PinDto {
  @IsOptional() @IsBoolean() pinned?: boolean;
}

export class StarDto {
  @IsOptional() @IsBoolean() starred?: boolean;
}

export class MuteDto {
  @IsOptional() @IsBoolean() muted?: boolean;
}

export class EphemeralDto {
  /** lifetime of new messages; null or 0 switches the timer off */
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(60 * 60 * 24 * 90)
  seconds: number | null;
}

export class DeliveredDto {
  @IsArray() @ArrayMaxSize(200) @IsInt({ each: true }) messageIds: number[];
}

const given = (_: unknown, v: unknown) =>
  v !== undefined && v !== null && v !== '';

export class UpdateGroupDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ValidateIf(given)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  avatar?: string;
}

export class CreateGroupDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ValidateIf(given)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  avatar?: string;
  @IsArray() @ArrayMaxSize(100) @IsInt({ each: true }) memberIds: number[];
}

export class AddParticipantDto {
  @IsInt() userId: number;
}
