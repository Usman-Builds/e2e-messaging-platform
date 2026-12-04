import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBase64,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const DEVICE_ID = /^[A-Za-z0-9+/_-]{16,64}={0,2}$/;

export class IdentityDto {
  @IsBase64() @MaxLength(128) identityKey: string;
  /** the secret half, encrypted by the client; opaque here */
  @IsString() @MaxLength(4000) backup: string;
  @IsBase64() @MaxLength(4000) storyKey: string;
  @IsBase64() @MaxLength(128) storyKeySignature: string;
}

export class RegisterDeviceDto {
  @Matches(DEVICE_ID) id: string;
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsBase64() @MaxLength(256) signatureKey: string;
}

export class KeyPackagesDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsBase64({}, { each: true })
  @MaxLength(8000, { each: true })
  packages: string[];

  @IsOptional() @IsBase64() @MaxLength(8000) lastResort?: string;
}

export class LinkRequestDto {
  @IsBase64() @MaxLength(4000) publicKey: string;
  /** shows the trusted device that the key came from whoever holds the code */
  @IsBase64() @MaxLength(128) proof: string;
}

export class LinkBundleDto {
  @IsString() @MaxLength(60_000) bundle: string;
}

export class ClaimDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @Matches(DEVICE_ID, { each: true })
  deviceIds: string[];
}

export class CommitDto {
  /** the epoch this commit was made in */
  @IsInt() @Min(0) epoch: number;
  @IsBase64() @MaxLength(400_000) commit: string;
  @IsOptional() @IsBase64() @MaxLength(400_000) welcome?: string;

  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @Matches(DEVICE_ID, { each: true })
  added: string[];

  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @Matches(DEVICE_ID, { each: true })
  removed: string[];
}

export class MlsMessageDto {
  @IsInt() @Min(1) epoch: number;
  @IsBase64() @MaxLength(90_000) data: string;
  /** false for receipts, reactions and other traffic nobody is alerted to */
  @IsOptional() @IsBoolean() notify?: boolean;
  /** uploads the recipients may download */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  mediaIds?: string[];
  /** shortens how long they stay available, for disappearing messages */
  @IsOptional() @IsInt() @Min(1) mediaSeconds?: number;
}

export class AckItemDto {
  @IsInt() chatId: number;
  @IsInt() @Min(1) upTo: number;
}

export class AckDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AckItemDto)
  chats: AckItemDto[];
}
