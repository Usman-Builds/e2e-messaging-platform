import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBase64,
  IsInt,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class IdentityKeyDto {
  /** public ECDH P-256 key as JWK text */
  @IsString() @MaxLength(1000) publicKey: string;
  @IsBase64() @MaxLength(4000) encryptedPrivateKey: string;
  @IsBase64() @MaxLength(32) privateKeyIv: string;
  @IsBase64() @MaxLength(64) privateKeySalt: string;
}

export class WrappedKeyDto {
  @IsInt() userId: number;
  @IsBase64() @MaxLength(200) wrappedKey: string;
  @IsBase64() @MaxLength(32) iv: string;
}

export class PublishKeyDto {
  @IsInt() conversationId: number;
  @IsInt() @Min(1) version: number;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(256)
  @ValidateNested({ each: true })
  @Type(() => WrappedKeyDto)
  keys: WrappedKeyDto[];
}

export class ConfirmKeyDto {
  @IsInt() conversationId: number;
  @IsInt() @Min(1) version: number;
}
