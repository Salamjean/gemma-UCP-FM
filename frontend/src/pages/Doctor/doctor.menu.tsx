import { FaClipboardCheck, FaFileSignature, FaHospitalUser, FaHourglassHalf, FaProcedures, FaShareSquare, FaShieldAlt, FaStethoscope, FaVideo } from 'react-icons/fa';
import { MdDashboard } from 'react-icons/md';
import type { RoleSpace } from '../../layouts/DashboardLayout/types';
import { api } from '../../services/api';
import {
  AffecterPatientMedecin,
  ChoixInscriptionMedecin,
  DossierMedicalMedecin,
  InscriptionUrgenceMedecin,
  InscrirePatientMedecin,
  ListePatientsMedecin,
  ParcoursMedecin,
  DocumentParcoursMedecin,
  PermissionsMedecin,
  PlanningMedecin,
} from './Agent';
import { DocumentConsultation, FormulaireConsultation, Historique, Nouvelles, SuiviMereEnfant, TousLesPatients } from './Consultations';
import { DetailDeces, DetailNaissance, EnregistrerDeces, ListeDeces, ListeNaissances } from './Declarations';
import * as Hospitalisation from './Hospitalisation';
import { TableauDeBord } from './TableauDeBord';
import FicheReference from './Documents/FicheReference';
import { JoindreResultat, RefereDetail, Referes, ResumeExpertise } from './Referes';
import { Referencement } from './Referencement';
import { Telemedecine } from './Telemedecine';
import { ProgrammerTelemedecineMedecin } from './Telemedecine/Programmer';
import { DocumentExpertiseMedecin, ReponsesExpertiseEnvoyeesMedecin, ResultatExpertiseMedecin, ResultatsExpertiseMedecin } from './ResultatsExpertise';

/** Badge du menu : télémédecines attribuées + téléconsultations et télé-expertises diffusées au service en attente */
const compterTelemedecines = async () => {
  const [directes, teleDispo, expDispo] = await Promise.all([
    api.doctor.telemedecines('en-attente').then((d) => d.compteurs.enAttente).catch(() => 0),
    api.doctor.teleconsultationsDisponibles().then((l) => l.length).catch(() => 0),
    api.doctor.referes.disponibles().then((l) => l.length).catch(() => 0),
  ]);
  return directes + teleDispo + expDispo;
};
/** Badge du menu Référencement : références adressées au service + références attribuées en attente */
const compterReferencements = async () => {
  const [dispo, recues] = await Promise.all([
    api.doctor.referencesDisponibles().then((l) => l.length).catch(() => 0),
    api.doctor.referencesRecues('en-attente').then((d) => d.compteurs.enAttente).catch(() => 0),
  ]);
  return dispo + recues;
};
/** Badge du menu : résultats d'expertise reçus non lus */
const compterResultats = () => api.doctor.resultatsExpertise.nonLus().then((r) => r.nonLus);

/**
 * ESPACE MÉDECIN / SAGE-FEMME (rôle "doctor") — menu de la sidebar ET routes.
 * Repris de Laravel : partials/inc/agent/_doctor.blade.php et _sage.blade.php
 */
export const doctorSpace: RoleSpace = {
  role: 'doctor',
  basePath: '/medecin',
  menu: [
    { label: 'Tableau de bord', icon: MdDashboard, path: '', element: <TableauDeBord /> },
    // Patients : inscrire un patient, le rechercher et l'affecter (comme l'infirmier)
    {
      label: 'Patients',
      icon: FaHospitalUser,
      children: [
        { label: 'Inscrire un patient', path: 'patients/inscrire', element: <ChoixInscriptionMedecin /> },
        { label: 'Vérifier / Rechercher', path: 'patients/affecter', element: <AffecterPatientMedecin /> },
        { label: 'Liste des patients', path: 'patients/liste', element: <ListePatientsMedecin /> },
      ],
      // Ouvertes depuis la page « Inscrire un patient » (choix : complète ou d'urgence)
      hiddenPages: [
        { label: 'Inscription complète', path: 'patients/inscrire/complete', element: <InscrirePatientMedecin /> },
        { label: "Inscription d'urgence", path: 'patients/inscrire/urgence', element: <InscriptionUrgenceMedecin /> },
        // Dossier médical du patient trouvé (Vérifier / Rechercher) et parcours d'une intervention
        { label: 'Dossier médical', path: 'patients/:id/dossier', element: <DossierMedicalMedecin /> },
        { label: 'Parcours', path: 'patients/:id/parcours/:consultationId', element: <ParcoursMedecin /> },
        { label: 'Document du parcours', path: 'patients/:id/parcours/:consultationId/document/:type', element: <DocumentParcoursMedecin /> },
      ],
    },
    // Remplace « Appels Vidéo HD » : télémédecines programmées par l'infirmier ou demandées en ligne
    {
      label: 'Télémédecine',
      icon: FaVideo,
      path: 'telemedecine',
      element: <Telemedecine />,
      badge: compterTelemedecines,
      // Bouton « Programmer » : recherche du patient puis téléconsultation ou télé-expertise
      hiddenPages: [{ label: 'Programmer', path: 'telemedecine/programmer', element: <ProgrammerTelemedecineMedecin /> }],
    },
    // Référencement : demandes dont l'issue est « Référence » (adressées au service ou attribuées au médecin)
    {
      label: 'Référencement',
      icon: FaShareSquare,
      path: 'referencement',
      element: <Referencement />,
      badge: compterReferencements,
    },
    // Consultations : plus de sous-onglets, l'onglet ouvre directement l'historique.
    // Les autres pages restent accessibles par les liens (tableau de bord, formulaire…).
    {
      label: 'Consultations',
      icon: FaStethoscope,
      path: 'consultations/historique',
      element: <Historique />,
      hiddenPages: [
        { label: 'Nouvelles', path: 'consultations/nouvelles', element: <Nouvelles /> },
        { label: 'Tous les patients', path: 'consultations/tous-les-patients', element: <TousLesPatients /> },
        { label: 'Suivi mère-enfant', path: 'consultations/suivi-mere-enfant', element: <SuiviMereEnfant /> },
        { label: 'Consultation', path: 'consultations/:id', element: <FormulaireConsultation /> },
        { label: 'Document', path: 'consultations/:id/document/:type', element: <DocumentConsultation /> },
        // Patient référé par un·e infirmier·ère : sa fiche de référence
        { label: 'Fiche de référence', path: 'consultations/reference/:id', element: <FicheReference /> },
      ],
    },
    // Télé-expertises que j'ai demandées : délai et résultat joint par l'expert
    {
      label: 'Réponses d’expertise',
      icon: FaClipboardCheck,
      path: 'resultats-expertise',
      element: <ResultatsExpertiseMedecin />,
      badge: compterResultats,
      hiddenPages: [
        { label: 'Réponses envoyées', path: 'resultats-expertise/envoyees', element: <ReponsesExpertiseEnvoyeesMedecin /> },
        { label: 'Réponse', path: 'resultats-expertise/:origineId', element: <ResultatExpertiseMedecin /> },
        // Prescriptions de l'expert (ordonnance, examens, arrêt) à imprimer / télécharger en PDF
        { label: 'Prescription de l’expert', path: 'resultats-expertise/:origineId/document/:type', element: <DocumentExpertiseMedecin /> },
      ],
    },
    // Référés : onglet retiré du menu (les télé-expertises sont dans Télémédecine) ; pages gardées pour les liens
    {
      label: 'Référés',
      icon: FaShareSquare,
      path: 'referes',
      element: <Referes />,
      visible: () => false,
      hiddenPages: [
        { label: 'Référence', path: 'referes/:id', element: <RefereDetail /> },
        // Fin de consultation d'une télé-expertise : l'expert joint son résultat
        { label: 'Joindre la réponse', path: 'referes/:id/resultat', element: <JoindreResultat /> },
        // Résumé imprimable / PDF de la demande de télé-expertise
        { label: 'Résumé de télé-expertise', path: 'referes/:id/resume', element: <ResumeExpertise /> },
      ],
    },
    // Déclarations : onglet retiré du menu ; pages gardées (certificat de naissance ouvert depuis le formulaire)
    {
      label: 'Déclarations',
      icon: FaFileSignature,
      visible: () => false,
      hiddenPages: [
        { label: 'Détail décès', path: 'declarations/deces/:id', element: <DetailDeces /> },
        { label: 'Détail naissance', path: 'declarations/naissances/:id', element: <DetailNaissance /> },
      ],
      children: [
        { label: 'Enregistrer un décès', path: 'declarations/enregistrer-deces', element: <EnregistrerDeces /> },
        { label: 'Liste des décès', path: 'declarations/deces', element: <ListeDeces /> },
        { label: 'Liste des naissances', path: 'declarations/naissances', element: <ListeNaissances /> },
      ],
    },
    // Hospitalisation : onglet retiré du menu ; pages gardées (ouvertes depuis l'issue « Hospitalisation »)
    {
      label: 'Hospitalisation',
      icon: FaProcedures,
      visible: () => false,
      hiddenPages: [{ label: 'Suivi', path: 'hospitalisation/:id', element: <Hospitalisation.Suivi /> }],
      children: [
        { label: 'En attente', path: 'hospitalisation/en-attente', element: <Hospitalisation.EnAttente /> },
        { label: 'En cours', path: 'hospitalisation/en-cours', element: <Hospitalisation.EnCours /> },
        { label: 'Historique', path: 'hospitalisation/historique', element: <Hospitalisation.Historique /> },
      ],
    },
    { label: 'Permission', icon: FaShieldAlt, path: 'permission', element: <PermissionsMedecin /> },
    { label: 'Planning', icon: FaHourglassHalf, path: 'planning', element: <PlanningMedecin /> },
  ],
};
