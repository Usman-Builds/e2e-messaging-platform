import { IsEmail, IsString, MaxLength } from 'class-validator';

export class VerifyEmailDto {
  @IsString() @MaxLength(2000) token: string;
}

export class ResendVerificationDto {
  @IsEmail() email: string;
}
