import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class AddContactDto {
  @IsString() @MaxLength(30) username: string;
}

export class ContactPreferenceDto {
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() favorite?: boolean;
}
