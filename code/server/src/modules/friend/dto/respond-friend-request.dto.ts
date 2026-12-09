import { IsBoolean, IsNumber } from 'class-validator';
import { Type } from 'class-transformer';

export class RespondFriendRequestDto {
  @Type(() => Number)
  @IsNumber()
  requestId: number;

  @IsBoolean()
  accept: boolean;
}
