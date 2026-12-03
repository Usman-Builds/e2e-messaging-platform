import { Transform } from 'class-transformer';
import { IsString, Matches } from 'class-validator';

export class SetUsernameDto {
  @IsString()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @Matches(/^[a-z0-9_.]{3,30}$/, {
    message: 'username must be 3-30 letters, numbers, dots or underscores',
  })
  username: string;
}
