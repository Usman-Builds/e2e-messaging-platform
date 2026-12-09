import { IsString, Length } from 'class-validator';

export class CodeDto {
  @IsString() @Length(6, 20) code: string;
}

export class VerifyTwoFactorDto extends CodeDto {
  @IsString() challengeToken: string;
}
