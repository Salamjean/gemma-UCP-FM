import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { ArretDto, MedicamentDto } from '../../../doctor/consultations/dto/consultation.dto';

/** Vérification d'identité du personnel consultant avant modification sur un compte de service */
export class VerifierPersonnelDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Le matricule est obligatoire.' })
  @MaxLength(50)
  matricule: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^[0-9]{10}$/, { message: 'Le contact doit contenir exactement 10 chiffres.' })
  contact: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Le nom et les prénoms sont obligatoires.' })
  @MaxLength(191)
  nomPrenoms: string;
}

/** Modification du bilan médical (motif, examen physique, diagnostic) depuis le dossier médical */
export class ModifierBilanDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Le motif de consultation est obligatoire.' })
  @MaxLength(1000)
  motif: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  examenPhysique?: string | null;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  diagnostic?: string | null;
}

/** Ajout de prescriptions (ordonnance, examens, arrêt de travail) depuis le dossier médical */
export class CompleterPrescriptionsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MedicamentDto)
  medicaments?: MedicamentDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(191, { each: true })
  examens?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => ArretDto)
  arret?: ArretDto;
}
