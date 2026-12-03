import { IsNumber } from 'class-validator';
import { Type } from 'class-transformer';

export class RemoveFriendDto {
  @Type(() => Number)
  @IsNumber()
  userId: number;
}