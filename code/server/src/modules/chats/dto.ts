import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  Max,
  Min,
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

/** A group's name and picture are encrypted, so only members are listed here. */
export class CreateGroupDto {
  @IsArray() @ArrayMaxSize(100) @IsInt({ each: true }) memberIds: number[];
}

export class AddParticipantDto {
  @IsInt() userId: number;
}
