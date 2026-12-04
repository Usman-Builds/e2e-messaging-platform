import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class OpenChatDto {
  @IsInt() userId: number;
}

export class ArchiveDto {
  @IsOptional() @IsBoolean() archived?: boolean;
}

export class PinDto {
  @IsOptional() @IsBoolean() pinned?: boolean;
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
