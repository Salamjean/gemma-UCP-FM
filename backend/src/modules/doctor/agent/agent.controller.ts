import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, Res, UploadedFiles, UseGuards, UseInterceptors, Put } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { contexteAudit } from '../../../common/audit/audit.service';
import { DOCUMENT_MAX_SIZE, DOCUMENTS_MAX_PAR_ENVOI } from '../../../common/documents-prives';
import { identiteDepuisRequete } from '../../../common/verification-personnel';
import type { JwtPayload } from '../../auth/auth.service';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import { InfirmierAccueilService } from '../../infirmier/gestion-patients/accueil.service';
import { InfirmierDossierService } from '../../infirmier/gestion-patients/dossier.service';
import { AffectationDto, InscriptionPatientDto, MiseAJourPatientDto } from '../../infirmier/gestion-patients/dto/accueil.dto';
import { CompleterPrescriptionsDto, ModifierBilanDto, VerifierPersonnelDto } from '../../infirmier/gestion-patients/dto/completer-prescriptions.dto';
import { InfirmierPatientsService, RecherchePatientParams } from '../../infirmier/gestion-patients/patients.service';
import { CreerPermissionDto, InfirmierPermissionsService } from '../../infirmier/permissions/permissions.service';
import { InfirmierPlanningService, MajDisponibilitesDto } from '../../infirmier/planning/planning.service';

type Req_ = Request & { user: JwtPayload };

/**
 * MÉDECIN / SAGE-FEMME : patients (inscription, recherche & affectation), permissions, planning.
 * Mêmes services que l'espace infirmier (agent de santé connecté : infirmier·ère OU médecin).
 */
@Controller('doctor')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('doctor')
export class DoctorAgentController {
  constructor(
    private readonly accueil: InfirmierAccueilService,
    private readonly patients: InfirmierPatientsService,
    private readonly permissions: InfirmierPermissionsService,
    private readonly planning: InfirmierPlanningService,
    private readonly dossiers: InfirmierDossierService,
  ) {}

  // --- Patients ---
  @Get('patients/options-accueil')
  optionsAccueil(@Req() req: Req_) {
    return this.accueil.options(req.user.sub);
  }

  @Post('patients')
  inscrire(@Req() req: Req_, @Body() dto: InscriptionPatientDto) {
    return this.accueil.inscrire(req.user.sub, dto, contexteAudit(req));
  }

  @Post('patients/:id/affecter')
  affecter(@Req() req: Req_, @Param('id', ParseIntPipe) id: number, @Body() dto: AffectationDto) {
    return this.accueil.affecter(req.user.sub, id, dto, contexteAudit(req));
  }

  /** Consultation du jour dans le service du médecin connecté, à son nom */
  @Post('patients/:id/consulter')
  consulter(@Req() req: Req_, @Param('id', ParseIntPipe) id: number) {
    return this.accueil.consulter(req.user.sub, id, contexteAudit(req));
  }

  @Get('patients/liste')
  liste(@Req() req: Req_) {
    return this.patients.liste(req.user.sub);
  }

  @Get('patients/rechercher')
  rechercher(@Req() req: Req_, @Query() params: RecherchePatientParams) {
    return this.patients.rechercher(req.user.sub, params);
  }

  /** Dossier médical complet du patient (toutes ses consultations), en lecture seule */
  @Get('patients/:id/dossier')
  dossier(@Req() req: Req_, @Param('id', ParseIntPipe) id: number) {
    return this.dossiers.dossier(req.user.sub, id, 'doctor');
  }

  /** Parcours complet d'une intervention du dossier */
  @Get('patients/:id/parcours/:consultationId')
  parcours(@Req() req: Req_, @Param('id', ParseIntPipe) id: number, @Param('consultationId', ParseIntPipe) consultationId: number) {
    return this.dossiers.parcours(req.user.sub, id, consultationId, 'doctor');
  }

  /** Documents imprimables (ordonnance, examens, arrêt) d'une consultation du parcours */
  @Get('patients/:id/parcours/:consultationId/documents')
  documentsParcours(@Req() req: Req_, @Param('id', ParseIntPipe) id: number, @Param('consultationId', ParseIntPipe) consultationId: number) {
    return this.dossiers.documentsParcours(req.user.sub, id, consultationId, 'doctor');
  }

  /** Fichier joint d'une consultation du parcours (aperçu ou téléchargement) */
  @Get('patients/:id/parcours/:consultationId/fichiers/:docId')
  async fichierParcours(
    @Req() req: Req_,
    @Res() res: Response,
    @Param('id', ParseIntPipe) id: number,
    @Param('consultationId', ParseIntPipe) consultationId: number,
    @Param('docId') docId: string,
    @Query('apercu') apercu?: string,
  ) {
    const { doc, contenu } = await this.dossiers.lireFichierParcours(req.user.sub, id, consultationId, docId, 'doctor');
    res.setHeader('Content-Type', doc.type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${apercu === '1' ? 'inline' : 'attachment'}; filename="${encodeURIComponent(doc.nom)}"`);
    res.send(contenu);
  }

  /** Vérifier l'identité du personnel consultant avant modification sur un compte de service */
  @Post('patients/:id/parcours/:consultationId/verifier-personnel')
  verifierPersonnelParcours(
    @Req() req: Req_,
    @Param('id', ParseIntPipe) id: number,
    @Param('consultationId', ParseIntPipe) consultationId: number,
    @Body() dto: VerifierPersonnelDto,
  ) {
    return this.dossiers.verifierPersonnelParcours(req.user.sub, id, consultationId, dto, 'doctor');
  }

  /** Compléter les prescriptions d'une consultation depuis le dossier médical */
  @Post('patients/:id/parcours/:consultationId/prescriptions')
  completerPrescriptions(
    @Req() req: Req_,
    @Param('id', ParseIntPipe) id: number,
    @Param('consultationId', ParseIntPipe) consultationId: number,
    @Body() dto: CompleterPrescriptionsDto,
  ) {
    return this.dossiers.completerPrescriptions(req.user.sub, id, consultationId, dto, 'doctor', identiteDepuisRequete(req));
  }

  /** Ajouter des fichiers joints à une consultation depuis le dossier médical */
  @Post('patients/:id/parcours/:consultationId/fichiers')
  @UseInterceptors(FilesInterceptor('fichiers', DOCUMENTS_MAX_PAR_ENVOI, { limits: { fileSize: DOCUMENT_MAX_SIZE } }))
  ajouterFichiersParcours(
    @Req() req: Req_,
    @Param('id', ParseIntPipe) id: number,
    @Param('consultationId', ParseIntPipe) consultationId: number,
    @UploadedFiles() fichiers: Express.Multer.File[],
    @Body('libelles') libelles: string | string[],
  ) {
    return this.dossiers.ajouterFichiersParcours(
      req.user.sub,
      id,
      consultationId,
      fichiers ?? [],
      Array.isArray(libelles) ? libelles : libelles ? [libelles] : [],
      'doctor',
      identiteDepuisRequete(req),
    );
  }

  /** Modifier le bilan médical (motif, examen physique, diagnostic) d'une consultation depuis le dossier médical */
  @Put('patients/:id/parcours/:consultationId/bilan')
  modifierBilan(
    @Req() req: Req_,
    @Param('id', ParseIntPipe) id: number,
    @Param('consultationId', ParseIntPipe) consultationId: number,
    @Body() dto: ModifierBilanDto,
  ) {
    return this.dossiers.modifierBilan(req.user.sub, id, consultationId, dto, 'doctor', identiteDepuisRequete(req));
  }

  @Get('patients/:id/identite')
  identite(@Req() req: Req_, @Param('id', ParseIntPipe) id: number) {
    return this.accueil.identite(req.user.sub, id);
  }

  @Put('patients/:id')
  modifierPatient(@Req() req: Req_, @Param('id', ParseIntPipe) id: number, @Body() dto: MiseAJourPatientDto) {
    return this.accueil.modifier(req.user.sub, id, dto, contexteAudit(req));
  }

  // --- Permissions ---
  @Get('permissions')
  getPermissions(@Req() req: Req_) {
    return this.permissions.getPermissions(req.user.sub);
  }

  @Post('permissions')
  creerPermission(@Req() req: Req_, @Body() dto: CreerPermissionDto) {
    return this.permissions.creerPermission(req.user.sub, dto);
  }

  // --- Planning ---
  @Get('planning')
  getPlanning(@Req() req: Req_) {
    return this.planning.getPlanning(req.user.sub);
  }

  @Post('planning/disponibilites')
  majDisponibilites(@Req() req: Req_, @Body() dto: MajDisponibilitesDto) {
    return this.planning.majDisponibilites(req.user.sub, dto);
  }
}
