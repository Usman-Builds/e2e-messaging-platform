import { Visibility } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

const present = (_: unknown, v: unknown) =>
  v !== undefined && v !== null && v !== '';

export class ProfileDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(280) bio?: string;
  /** status message, stored in `bio` */
  @IsOptional() @IsString() @MaxLength(280) status?: string;
  @ValidateIf(present)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  avatar?: string;
}

export class ThemeDto {
  @IsBoolean() darkMode: boolean;
}

export class NotificationSettingsDto {
  @IsOptional() @IsBoolean() notifyMessages?: boolean;
  @IsOptional() @IsBoolean() notifyGroups?: boolean;
  @IsOptional() @IsBoolean() notifyEmail?: boolean;
  @IsOptional() @IsBoolean() notifySms?: boolean;
  @ValidateIf(present)
  @Matches(/^\+[1-9]\d{6,14}$/, { message: 'phone must be in +E.164 format' })
  phone?: string;
}

export class PrivacyDto {
  @IsOptional() @IsBoolean() readReciepts?: boolean;
  @IsOptional() @IsBoolean() onlineStatus?: boolean;
  @IsOptional() @IsBoolean() groupAdd?: boolean;
  @IsOptional() @IsEnum(Visibility) lastSeenVisibility?: Visibility;
  @IsOptional() @IsEnum(Visibility) avatarVisibility?: Visibility;
}

/** Account and privacy settings accepted by `PUT /users/me/settings`. */
export class SettingsDto extends PrivacyDto {
  @IsOptional() @IsBoolean() darkMode?: boolean;
}

export class UpdateUserDto extends ProfileDto {
  @IsOptional() @IsBoolean() darkMode?: boolean;
  @IsOptional() @IsBoolean() readReciepts?: boolean;
  @IsOptional() @IsBoolean() onlineStatus?: boolean;
  @IsOptional() @IsBoolean() groupAdd?: boolean;
}

/** What a person gives to show it is them before a sensitive action. */
export class ReauthenticateDto {
  @IsOptional() @IsString() @MaxLength(72) password?: string;
  @IsOptional() @IsString() @MaxLength(20) code?: string;
}

export class ChangePasswordDto {
  @IsOptional() @IsString() @MaxLength(72) currentPassword?: string;
  @IsOptional() @IsString() @MaxLength(20) code?: string;
  @IsString() @MinLength(8) @MaxLength(72) newPassword: string;
}
