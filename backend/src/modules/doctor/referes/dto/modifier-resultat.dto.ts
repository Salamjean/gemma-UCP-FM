import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Modification des consignes et de l'avis d'une réponse de télé-expertise déjà envoyée */
export class ModifierResultatDto {
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  conduite?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  avis?: string;
}
