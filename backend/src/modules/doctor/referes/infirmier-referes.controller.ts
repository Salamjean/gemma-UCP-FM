import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Req, Res, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { DOCUMENT_MAX_SIZE, DOCUMENTS_MAX_PAR_ENVOI } from '../../../common/documents-prives';
import type { JwtPayload } from '../../auth/auth.service';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import { ModifierResultatDto } from './dto/modifier-resultat.dto';
import { DoctorReferesService } from './referes.service';

type Req_ = Request & { user: JwtPayload };

/** /api/infirmier/referes : réception et prise en charge des télé-expertises par l'infirmier·ère (identique au médecin) */
@Controller('infirmier/referes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('infirmier')
export class InfirmierReferesController {
  constructor(private readonly service: DoctorReferesService) {}

  /** GET /api/infirmier/referes/disponibles → télé-expertises adressées au service à prendre en charge */
  @Get('disponibles')
  disponibles(@Req() req: Req_) {
    return this.service.disponibles(req.user.sub, 'infirmier');
  }

  /** GET /api/infirmier/referes/:origineId → fiche et résumé de la télé-expertise */
  @Get(':origineId')
  detail(@Req() req: Req_, @Param('origineId', ParseIntPipe) origineId: number) {
    return this.service.detail(req.user.sub, origineId, 'infirmier');
  }

  /** POST /api/infirmier/referes/:origineId/prendre-en-charge → télé-expertise attribuée à l'infirmier·ère */
  @Post(':origineId/prendre-en-charge')
  prendreEnCharge(@Req() req: Req_, @Param('origineId', ParseIntPipe) origineId: number) {
    return this.service.prendreEnCharge(req.user.sub, origineId, 'infirmier');
  }

  /** POST /api/infirmier/referes/:origineId/resultat (multipart) → réponse de l'infirmier·ère */
  @Post(':origineId/resultat')
  @UseInterceptors(FilesInterceptor('fichiers', DOCUMENTS_MAX_PAR_ENVOI, { limits: { fileSize: DOCUMENT_MAX_SIZE } }))
  envoyerResultat(
    @Req() req: Req_,
    @Param('origineId', ParseIntPipe) origineId: number,
    @UploadedFiles() fichiers: Express.Multer.File[],
    @Body('avis') avis: string,
    @Body('conduite') conduite: string,
    @Body('libelles') libelles: string | string[],
  ) {
    return this.service.envoyerResultat(
      req.user.sub,
      origineId,
      avis,
      conduite,
      fichiers ?? [],
      Array.isArray(libelles) ? libelles : libelles ? [libelles] : [],
      'infirmier',
    );
  }

  /** PUT /api/infirmier/referes/:origineId/resultat → modifier l'avis et les consignes d'une réponse déjà envoyée */
  @Put(':origineId/resultat')
  modifierResultat(@Req() req: Req_, @Param('origineId', ParseIntPipe) origineId: number, @Body() dto: ModifierResultatDto) {
    return this.service.modifierResultat(req.user.sub, origineId, dto.avis, dto.conduite, 'infirmier');
  }

  /** POST /api/infirmier/referes/:origineId/resultat/documents (multipart) → documents ajoutés à la réponse */
  @Post(':origineId/resultat/documents')
  @UseInterceptors(FilesInterceptor('fichiers', DOCUMENTS_MAX_PAR_ENVOI, { limits: { fileSize: DOCUMENT_MAX_SIZE } }))
  ajouterDocumentsResultat(
    @Req() req: Req_,
    @Param('origineId', ParseIntPipe) origineId: number,
    @UploadedFiles() fichiers: Express.Multer.File[],
    @Body('libelles') libelles: string | string[],
  ) {
    return this.service.ajouterDocumentsResultat(
      req.user.sub,
      origineId,
      fichiers ?? [],
      Array.isArray(libelles) ? libelles : libelles ? [libelles] : [],
      'infirmier',
    );
  }

  /** GET /api/infirmier/referes/:origineId/documents/:docId → téléchargement (protégé) */
  @Get(':origineId/documents/:docId')
  async fichier(@Req() req: Req_, @Param('origineId', ParseIntPipe) origineId: number, @Param('docId') docId: string, @Res() res: Response) {
    const { doc, contenu } = await this.service.fichier(req.user.sub, origineId, docId, 'infirmier');
    const ext = doc.nom.includes('.') ? doc.nom.slice(doc.nom.lastIndexOf('.')) : '';
    const nom = `${doc.libelle}${ext}`.replace(/["\\\r\n]/g, '');
    res.setHeader('Content-Type', doc.type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(nom)}"; filename*=UTF-8''${encodeURIComponent(nom)}`);
    res.send(contenu);
  }
}
