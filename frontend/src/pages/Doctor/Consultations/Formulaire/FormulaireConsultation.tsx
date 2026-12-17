import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { IconType } from 'react-icons';
import { FaPaperPlane,
  FaClipboardCheck,
  FaArrowLeft,
  FaArrowRight,
  FaBed,
  FaCheck,
  FaClipboardList,
  FaDoorOpen,
  FaFlask,
  FaHeartbeat,
  FaNotesMedical,
  FaPills,
  FaPlus,
  FaRedo,
  FaSave,
  FaSearch,
  FaShareSquare,
  FaStethoscope,
  FaTimes,
  FaUserMd,
  FaFileDownload,
  FaFilePdf,
  FaDownload,
  FaPhoneVolume,
  FaVideo,
} from 'react-icons/fa';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import ConfirmDialog from '../../../../components/ConfirmDialog';
import SelectRecherche from '../../../../components/SelectRecherche/SelectRecherche';
import VerificationPersonnel from '../../../../components/VerificationPersonnel';
import { alerte, messageErreur } from '../../../../services/alertes';
import { apiReferes } from '../../../../services/api';
import { useEspaceConsultation } from './espace';
import c from '../../../../styles/espace.module.css';
import type { ConsultationCurativeValeurs, DoctorConsultationFormulaire, DocumentReference, MedicamentPrescrit, PersonnelConsultant } from '../../../../types';
import { age } from '../../../Infirmier/GestionPatients/DossierMedical/outils';
import { formaterCode5225, REGEX_CODE_5225 } from '../../../Infirmier/Accueil/InscrirePatient';
import { AvatarPatient, heure, jour } from '../ListeConsultations';
import s from './FormulaireConsultation.module.css';
import { DOCUMENTS as DOCUMENTS_IMPRIMABLES } from '../../Documents/DocumentConsultation';
import IssueHospitalisation, { hospitalisationVide, type HospitalisationSaisie } from './IssueHospitalisation';
import ChoixMedecinReference, { ChoixServiceExterne, momentReferenceValide, momentReferenceVide, type MomentReference } from './ChoixMedecinReference';

/** Télé-expertise : délai de réponse (tableaux cliniques de télémédecine) */
const URGENTE = 'Urgente · moins de 30 min';
const PROGRAMMEE = 'Programmée · 24 à 48 h';
/** Champs envoyés : urgente → le serveur prend maintenant ; programmée → date et heure choisies */
const momentPayload = (m: MomentReference) =>
  m.urgente ? { referenceUrgente: true } : { referenceUrgente: false, referenceDate: m.date, referenceHeure: m.heure };
import SuiteDonnee from './SuiteDonnee';
import EnvoiMedecin from './EnvoiMedecin';
import { FenetreQuitter, quitter, useGardeSortie } from './GardeSortie';
import IssueReference, { referenceEnvoiDirect, referenceManque, referencePayload, referenceVide, type ReferenceSaisie } from './IssueReference';
import IssueTelemedecine, { telemedecineManque, telemedecinePayload, telemedecineVide, type TelemedecineSaisie } from './IssueTelemedecine';
import { ouvrirAppelVideo } from '../../../../components/AppelVideo';
import { naissanceVide, preparerNaissance, type NaissanceSaisie } from './FormulaireAccouchement';
import { type ValeursPrenatales } from './FormulairePrenatal';
import { DocumentsReference, DocumentsRequerant, envoyerPieces, PiecesAJoindre, type PieceEnAttente } from './PiecesJointes';
import { type ChampMasque, masquerConstante } from '../../../../services/saisieConstantes';
import { REPERES } from '../../../../services/reperesConstantes';

type Valeurs = ConsultationCurativeValeurs;
type CleTexte = Exclude<keyof Valeurs, 'medicaments' | 'examens' | 'arret'>;

const ETAPES: { titre: string; detail: string; icone: IconType }[] = [
  { titre: 'Anamnèse', detail: 'Motif & antécédents', icone: FaClipboardList },
  { titre: 'Examen clinique', detail: 'Constantes & diagnostic', icone: FaStethoscope },
  { titre: 'Prescriptions', detail: 'Examens, arrêt, ordonnance', icone: FaPills },
  { titre: 'Issue', detail: 'Sortie du patient', icone: FaDoorOpen },
];

/** Télé-expertise reçue : étape finale du médecin expert */
const ETAPE_RESULTAT = { titre: 'Réponse', detail: 'Avis & consignes au requérant', icone: FaClipboardCheck };
/** Compte de service : étape avant l'Issue pour identifier le personnel qui fait la consultation */
const ETAPE_PERSONNEL = { titre: 'Personnel', detail: 'Identité du consultant', icone: FaUserMd };

/** Issues du formulaire curatif Laravel (mode_sortie) */
const ISSUES: { id: string; titre: string; detail: string; icone: IconType; ton: string }[] = [
  { id: 'sortie', titre: 'Sortie', detail: 'Le patient rentre chez lui', icone: FaDoorOpen, ton: 'vert' },
  // RÉFÉRENCE du patient (infirmier·ère et médecin), en interne ou en externe (fiche de référence pour le patient) ;
  // infirmier·ère, en interne avec un médecin choisi : la consultation continue chez lui (saisie reprise), elle n'est pas terminée
  { id: 'envoi-medecin', titre: 'Référence', detail: 'Interne ou externe, fiche pour le patient', icone: FaUserMd, ton: 'bleu' },
  { id: 'hospitalisation', titre: 'Hospitalisation', detail: 'Chambre, dossier et protocole', icone: FaBed, ton: 'rouge' },
  // Télé-expertise = référé (en interne ou en externe, choisi dans le bouton) avec partage de documents
  { id: 'teleexpertise', titre: 'Télé-expertise', detail: 'Avis sur documents, interne ou externe', icone: FaShareSquare, ton: 'bleu' },
  { id: 'teleconsultation', titre: 'Téléconsultation', detail: 'Avec un médecin à distance', icone: FaVideo, ton: 'bleu' },
  // Réservé à l'infirmier·ère : l'appel vidéo sonne chez les médecins de garde
  { id: 'urgence', titre: 'Appel d’urgence', detail: 'Les médecins de garde sont appelés', icone: FaPhoneVolume, ton: 'rouge' },
];

type DocPrescrit = 'examens' | 'arret' | 'ordonnance';
const DOCUMENTS: { id: DocPrescrit; titre: string; detail: string; icone: IconType }[] = [
  { id: 'examens', titre: 'Bulletin d’examens', detail: 'Analyses, imagerie', icone: FaFlask },
  { id: 'arret', titre: 'Arrêt de travail', detail: 'Repos médical', icone: FaNotesMedical },
  { id: 'ordonnance', titre: 'Ordonnance', detail: 'Médicaments à prescrire', icone: FaPills },
];

const OPERATIONS = [
  'Appendicectomie',
  'Cholécystectomie (ablation de la vésicule biliaire)',
  'Hernie réparatrice',
  'Césarienne',
  'Hystérectomie',
  'Myomectomie',
  'Prostatectomie',
  'Réparation de fracture',
  'Arthroplastie',
  'Chirurgie de la cataracte',
  'Amygdalectomie',
  'Adénoïdectomie',
  'Thyroïdectomie',
  'Pontage coronarien',
  'Résection intestinale',
  'Craniotomie (ouverture du crâne)',
  'Autre',
];

const EXAMENS_COURANTS = ['NFS', 'Glycémie', 'Goutte épaisse', 'TDR paludisme', 'Créatinine', 'Urée', 'Transaminases', 'CRP', 'ECBU', 'Radiographie thoracique', 'Échographie abdominale', 'Sérologie VIH'];
const VOIES_ADMINISTRATION = ['Orale', 'Injectable (IV)', 'Injectable (IM)', 'Cutanée', 'Rectale', 'Inhalée', 'Oculaire'];

const VALEURS_VIDES: Valeurs = {
  motif: '',
  hta: null,
  alcool: null,
  tabac: null,
  drepanocytaire: null,
  traitementMedicamenteux: null,
  traitementAnterieur: null,
  antecedentMedical: null,
  autreAntecedentMedical: null,
  antecedentChirurgical: null,
  nomOperation: null,
  autreAntecedentChirurgical: null,
  grossesse: null,
  ddr: null,
  descriptionGrossesse: null,
  poids: null,
  taille: null,
  imc: null,
  temperature: null,
  tension: null,
  pouls: null,
  saturation: null,
  glycemieAJeun: null,
  glycemieNonAJeun: null,
  frequenceRespiratoire: null,
  perimetreBrachial: null,
  perimetreCranien: null,
  zscore: null,
  tuberculose: null,
  examenPhysique: null,
  diagnostic: null,
  autresPathologies: null,
  tdrPaludisme: null,
  goutteEpaisse: null,
  mildaEligible: null,
  mildaRemise: null,
  cdipPropose: null,
  cdipRealise: null,
  codeDepistage: null,
  medicaments: [],
  examens: [],
  arret: null,
  modeSortie: 'sortie',
  justification: null,
};

const ajouterJours = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(n, 1) - 1);
  return d.toISOString().slice(0, 10);
};
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Choix segmenté (Oui / Non / NA, Positif / Négatif…) */
function Choix({ valeur, options, onChange, nom }: { valeur: string | null; options: string[]; onChange: (v: string | null) => void; nom: string }) {
  return (
    <div className={s.segments} role="radiogroup" aria-label={nom}>
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={valeur === o} className={valeur === o ? s.segmentActif : ''} onClick={() => onChange(valeur === o ? null : o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

/** Constantes avec masque de saisie */
const MASQUES_CONSTANTES: Partial<Record<string, ChampMasque>> = {
  tension: 'tension',
  temperature: 'temperature',
  poids: 'poids',
  glycemieAJeun: 'glycemie',
  glycemieNonAJeun: 'glycemie',
};

/**
 * MÉDECIN > CONSULTATIONS > FORMULAIRE DE CONSULTATION (curative)
 * Repris de Laravel : users/doctor/consultation/formulaire (currative.blade.php + post-consultation + issue),
 * en 4 étapes. Consultation terminée → fiche en consultation seule.
 */
export default function FormulaireConsultation() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { api, espace, racine } = useEspaceConsultation();
  const infirmier = espace === 'infirmier';
  const [fiche, setFiche] = useState<DoctorConsultationFormulaire | null>(null);
  // Télé-expertise programmée DIRECTEMENT (sans consultation préalable) : l'expert joint seulement son résultat (page dédiée)
  useEffect(() => {
    const e = fiche?.expertiseRecue;
    if (e && !e.avecConsultation && !fiche.lecture) navigate(`/medecin/referes/${e.origineId}/resultat`, { replace: true });
  }, [fiche, navigate]);
  const [erreur, setErreur] = useState(false);
  const [v, setV] = useState<Valeurs>(VALEURS_VIDES);
  const [etape, setEtape] = useState(0);
  const [sauvegardeEtape, setSauvegardeEtape] = useState(false);
  const [brouillonSauvegarde, setBrouillonSauvegarde] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  // Fiche terminée (mode « Voir ») : modification ultérieure de l'issue pour transférer le dossier (télé-expertise, référence, téléconsultation)
  const [editionIssue, setEditionIssue] = useState(false);
  // Infirmier·ère : « Envoyer au médecin » → fenêtre de choix du médecin (service + créneau)
  const [choixMedecin, setChoixMedecin] = useState(false);
  // Ouverte par « Consulter » (consultation toute neuve) : quitter sans issue propose de l'annuler
  const location = useLocation();
  const annulable = (location.state as { annulable?: boolean } | null)?.annulable === true;
  const [annulation, setAnnulation] = useState(false);
  // Télé-expertise reçue : l'expert indique, avant de terminer, s'il fournit un résultat au requérant
  // Rechargement de la fiche après enregistrement (pour afficher les documents à télécharger)
  const [rechargement, setRechargement] = useState(0);
  // Référence (interne / externe) : documents à joindre, puis documents déjà joints sur la fiche
  const [pieces, setPieces] = useState<PieceEnAttente[]>([]);
  const [references, setReferences] = useState<DocumentReference[]>([]);
  // Télé-expertise en interne : service (obligatoire) et médecin (facultatif : sinon tous les médecins du service)
  const [serviceInterne, setServiceInterne] = useState<number | null>(null);
  const [medecinReference, setMedecinReference] = useState<number | null>(null);
  // Télé-expertise : date et heure de la prise en charge (avant le choix du médecin)
  const [momentReference, setMomentReference] = useState<MomentReference>(momentReferenceVide());
  // Télé-expertise en externe : service (obligatoire), hôpital et médecin (facultatifs)
  const [serviceExterne, setServiceExterne] = useState<number | null>(null);
  const [hopitalExterne, setHopitalExterne] = useState<number | null>(null);
  const [medecinExterne, setMedecinExterne] = useState<number | null>(null);
  // Télé-expertise externe : hôpitaux du district (par défaut) ou hors du district
  const [expertiseHorsDistrict, setExpertiseHorsDistrict] = useState(false);
  // Issue « hospitalisation » : chambre, dossier et protocole (comme Laravel)
  const [hosp, setHosp] = useState<HospitalisationSaisie>(hospitalisationVide(null));
  // Issue « Téléconsultation » : date, heure, hôpital et médecin distant
  const [tele, setTele] = useState<TelemedecineSaisie>(telemedecineVide());
  // Issue « Référence » (infirmier·ère) : interne / externe, service, hôpital, médecin
  const [referenceSaisie, setReferenceSaisie] = useState<ReferenceSaisie>(referenceVide());
  // Issue « Appel d'urgence » : service appelé (null = tous les services du réseau)
  const [urgenceService, setUrgenceService] = useState<number | null>(null);
  const [servicesUrgence, setServicesUrgence] = useState<{ id: number; libelle: string; hopitaux: number }[] | null>(null);
  useEffect(() => {
    if (v.modeSortie !== 'urgence' || servicesUrgence) return;
    api
      .servicesExternes()
      .then(setServicesUrgence)
      .catch(() => setServicesUrgence([]));
  }, [v.modeSortie]);

  // Ordonnance : recherche de médicaments
  const [recherche, setRecherche] = useState('');
  const [resultats, setResultats] = useState<{ id: number; nom: string; unite: string | null }[]>([]);
  const [chercheEnCours, setChercheEnCours] = useState(false);
  const [voieAutre, setVoieAutre] = useState<Record<string, boolean>>({});
  const [examenSaisi, setExamenSaisi] = useState('');
  // Étape 3 : pour chaque document, Oui / Non avant de le remplir (null = pas encore répondu)
  const [prescrire, setPrescrire] = useState<Record<DocPrescrit, boolean | null>>({ ordonnance: null, examens: null, arret: null });
  const haut = useRef<HTMLDivElement>(null);
  // Formulaire de consultation standard uniquement pour tous les professionnels (médecin, sage-femme, laboratoire, infirmier…)
  const [pn, setPn] = useState<ValeursPrenatales>({});
  const prenatal = false;
  const postnatal = false;
  const accouchement = false;
  const maternite = false;
  // Télé-expertise reçue (demandée par un médecin ou un infirmier·ère), résultat pas encore envoyé :
  // dernière étape « Résultat » (fournir un résultat au requérant ? avis, consignes, documents)
  const etapeResultat = !!fiche?.expertiseRecue && !fiche.expertiseRecue.resultatEnvoye && !fiche.lecture;
  const etapesBase = ETAPES;
  // Étapes cliniques du formulaire standard (Anamnèse, Constantes & examen) avant les Prescriptions
  const E_CLINIQUE_FIN = 2;
  // Compte de service : étape « Personnel » juste avant « Issue »
  const etapePersonnel = !!fiche?.compteService || !!fiche?.personnelConsultant;
  // « Réponse » juste avant « Prescriptions », et « Personnel » (compte de service) juste avant « Issue »
  const etapesAvecReponse = etapeResultat
    ? [...etapesBase.slice(0, E_CLINIQUE_FIN), ETAPE_RESULTAT, ...etapesBase.slice(E_CLINIQUE_FIN)]
    : etapesBase;
  const etapes = etapePersonnel
    ? [...etapesAvecReponse.slice(0, -1), ETAPE_PERSONNEL, etapesAvecReponse[etapesAvecReponse.length - 1]]
    : etapesAvecReponse;
  // Étape « Réponse » : avis (obligatoire), consignes au requérant, documents
  const [avisResultat, setAvisResultat] = useState('');
  const [consignesResultat, setConsignesResultat] = useState('');
  const [piecesResultat, setPiecesResultat] = useState<PieceEnAttente[]>([]);
  // Étape « Personnel » (compte de service) : matricule, contact et nom & prénoms du consultant
  const [personnel, setPersonnel] = useState({ matricule: '', nomPrenoms: '', contact: '' });
  // Compte de service (consultation terminée) : vérification d'identité avant modification d'issue ou de documents
  const [identiteVerifiee, setIdentiteVerifiee] = useState<PersonnelConsultant | null>(null);
  const [verifEnAttente, setVerifEnAttente] = useState<{
    titre: string;
    suite: (identite: PersonnelConsultant) => void | Promise<void>;
  } | null>(null);
  const E_RESULTAT = E_CLINIQUE_FIN;
  const E_PRESC = E_CLINIQUE_FIN + (etapeResultat ? 1 : 0);
  const E_PERSONNEL = E_PRESC + 1;
  // Accouchement : déclaration de naissance (pré-remplie depuis le nouveau-né en arrivant sur l'étape)
  const [naissance, setNaissance] = useState<NaissanceSaisie>(naissanceVide());
  useEffect(() => {
    if (accouchement && etape === 4) setNaissance((n) => preparerNaissance(pn, n));
  }, [accouchement, etape, pn]);
  const E_ISSUE = E_PRESC + (etapePersonnel ? 2 : 1);

  useEffect(() => {
    let actif = true;
    api
      .formulaire(Number(id))
      .then((f) => {
        if (!actif) return;
        setFiche(f);
        setReferences(f.references ?? []);
        setPn(f.maternite ?? {});
        setNaissance(
          f.brouillon?.naissance && typeof f.brouillon.naissance === 'object'
            ? (f.brouillon.naissance as NaissanceSaisie)
            : naissanceVide(),
        );
        setPersonnel(
          f.personnelConsultant ?? { matricule: '', nomPrenoms: '', contact: '' },
        );
        if (f.brouillon?.reponseExpertise) {
          setAvisResultat(f.brouillon.reponseExpertise.avis ?? '');
          setConsignesResultat(f.brouillon.reponseExpertise.consignes ?? '');
        }
        setBrouillonSauvegarde(!!f.brouillon);
        // Issue « reference » (référence du patient) : affichée sur la carte « Référence »
        setV({ ...VALEURS_VIDES, ...f.valeurs, modeSortie: f.valeurs.modeSortie === 'reference' ? 'envoi-medecin' : (f.valeurs.modeSortie ?? 'sortie') });
        // Déjà renseigné → Oui ; fiche terminée sans le document → Non ; sinon brouillon ou à choisir
        const deja = (present: boolean) => (present ? true : f.lecture ? false : null);
        const bp = f.brouillon?.prescrire;
        setPrescrire({
          ordonnance: f.valeurs.medicaments.length > 0 ? true : (bp?.ordonnance ?? deja(false)),
          examens: f.valeurs.examens.length > 0 ? true : (bp?.examens ?? deja(false)),
          arret: f.valeurs.arret ? true : (bp?.arret ?? deja(false)),
        });
      })
      .catch((e) => {
        if (!actif) return;
        setErreur(true);
        alerte.echec(`Impossible d'ouvrir la consultation : ${messageErreur(e)}`);
      });
    return () => {
      actif = false;
    };
  }, [id, rechargement]);

  // IMC toujours calculé à partir du poids et de la taille (taille en cm ou en m)
  const imcCalcule = useMemo(() => {
    const p = parseFloat(v.poids ?? '');
    const t = parseFloat(v.taille ?? '');
    return !isNaN(p) && !isNaN(t) && t > 0 ? (p / (t > 3 ? t / 100 : t) ** 2).toFixed(1) : v.imc;
  }, [v.poids, v.taille, v.imc]);

  // Recherche de médicaments (différée)
  useEffect(() => {
    const q = recherche.trim();
    if (q.length < 2) {
      setResultats([]);
      return;
    }
    setChercheEnCours(true);
    const t = setTimeout(() => {
      api
        .medicaments(q)
        .then(setResultats)
        .catch(() => setResultats([]))
        .finally(() => setChercheEnCours(false));
    }, 300);
    return () => clearTimeout(t);
  }, [recherche]);

  const lecture = !!fiche?.lecture;
  const maj = (k: CleTexte) => (val: string | null) => setV((x) => ({ ...x, [k]: val === '' ? null : val }));
  const champ = (k: CleTexte) => ({
    value: (k === 'imc' ? imcCalcule : (v[k] as string | null)) ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      // Constantes : séparateur « / » (tension 12/8) ou « . » (37.2, 72.5, 1.05) ajouté automatiquement
      const masque = MASQUES_CONSTANTES[k];
      maj(k)(masque ? masquerConstante(masque, e.target.value, (v[k] as string | null) ?? '') : e.target.value);
    },
  });
  const feminin = (fiche?.patient.genre ?? '').toLowerCase().startsWith('f');
  const patientVih = !!fiche?.patient.vihSida;

  /** Message bloquant si l'étape 3 n'est pas complète (null = tout est bon) */
  const prescriptionsIncompletes = () => {
    if (DOCUMENTS.some((d) => prescrire[d.id] === null)) return 'Indiquez d’abord pour chaque document (ordonnance, examens, arrêt de travail) s’il faut le prescrire : Oui ou Non.';
    if (prescrire.ordonnance && v.medicaments.length === 0) return 'Ajoutez au moins un médicament à l’ordonnance, ou répondez « Non ».';
    if (prescrire.examens && v.examens.length === 0) return 'Ajoutez au moins un examen au bulletin, ou répondez « Non ».';
    return null;
  };

  /** Oui / Non pour un document ; « Non » efface ce qui avait été saisi */
  const choisirDocument = (doc: DocPrescrit, oui: boolean | null) => {
    setPrescrire((x) => ({ ...x, [doc]: oui }));
    if (oui) {
      if (doc === 'arret') setV((x) => ({ ...x, arret: x.arret ?? { dateDebut: aujourdhui(), dateFin: ajouterJours(aujourdhui(), 3), nbJour: 3 } }));
      return;
    }
    setV((x) => ({ ...x, ...(doc === 'ordonnance' ? { medicaments: [] } : doc === 'examens' ? { examens: [] } : { arret: null }) }));
    if (doc === 'ordonnance') {
      setRecherche('');
      setResultats([]);
    }
  };

  /** Message bloquant si l'étape Personnel (compte de service) n'est pas complète */
  const personnelIncomplet = () => {
    if (!etapePersonnel || lecture) return null;
    if (!/^[A-Za-z0-9-]{1,50}$/.test(personnel.matricule.trim())) return 'Veuillez renseigner le matricule du personnel qui fait la consultation.';
    if (personnel.nomPrenoms.trim().length < 3) return 'Veuillez renseigner le nom et les prénoms du personnel (3 caractères minimum).';
    if (!/^[0-9]{10}$/.test(personnel.contact)) return 'Le contact du personnel doit contenir exactement 10 chiffres.';
    return null;
  };

  const allerA = async (n: number) => {
    if (sauvegardeEtape) return;
    if (!lecture && n > etape && etape === 0 && !v.motif.trim()) {
      alerte.attention('Veuillez renseigner le motif de consultation.');
      return;
    }
    if (!lecture && !maternite && !patientVih && n > 1 && etape <= 1 && v.cdipRealise === 'Oui') {
      const code = (v.codeDepistage ?? '').trim().toUpperCase();
      if (!code) {
        setEtape(1);
        alerte.attention('Veuillez renseigner le code dépistage client (obligatoire lorsque le CDIP est réalisé).');
        return;
      }
      if (!REGEX_CODE_5225.test(code)) {
        setEtape(1);
        alerte.attention('Format du code dépistage invalide (4 à 5 car. / 1 à 2 car. / 1 à 2 car. / 4 à 5 car.).');
        return;
      }
    }
    if (!lecture && n > E_PRESC && etape >= E_PRESC) {
      const message = prescriptionsIncompletes();
      if (message) {
        setEtape(E_PRESC);
        alerte.attention(message);
        return;
      }
    }
    if (!lecture && etapePersonnel && n > E_PERSONNEL && etape >= E_PERSONNEL) {
      const message = personnelIncomplet();
      if (message) {
        setEtape(E_PERSONNEL);
        alerte.attention(message);
        return;
      }
    }
    // Enregistrement progressif de tout ce qui a été saisi lorsqu'on avance (« Suivant » ou étape suivante)
    if (!lecture && fiche && n > etape) {
      setSauvegardeEtape(true);
      try {
        await api.sauvegarderBrouillon(fiche.consultation.id, {
          ...v,
          imc: imcCalcule ?? v.imc,
          ...(maternite ? { _maternite: pn } : {}),
          ...(accouchement ? { _naissance: naissance } : {}),
          _prescrire: prescrire,
          ...(etapePersonnel ? { _personnel: personnel } : {}),
          ...(etapeResultat ? { _reponseExpertise: { avis: avisResultat, consignes: consignesResultat } } : {}),
          _etape: n,
        });
        setBrouillonSauvegarde(true);
      } catch (err) {
        alerte.echec(`Impossible d’enregistrer cette étape : ${messageErreur(err)}`);
        setSauvegardeEtape(false);
        return;
      }
      setSauvegardeEtape(false);
    }
    setEtape(n);
    haut.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /** Ajout d'un médicament de la liste, ou saisi (id null) s'il n'existe pas dans la liste */
  const ajouterMedicament = (m: { id: number | null; nom: string; unite: string | null }) => {
    if (v.medicaments.some((x) => (m.id ? x.drugId === m.id : x.nom.trim().toLowerCase() === m.nom.trim().toLowerCase()))) {
      alerte.attention('Ce médicament est déjà sur l’ordonnance.');
      return;
    }
    setV((x) => ({ ...x, medicaments: [...x.medicaments, { drugId: m.id, nom: m.nom, unite: m.unite, quantite: null, posologie: null, duree: null, voie: null, conseil: null }] }));
    setRecherche('');
    setResultats([]);
  };
  const majMedicament = (i: number, patch: Partial<MedicamentPrescrit>) => setV((x) => ({ ...x, medicaments: x.medicaments.map((m, j) => (j === i ? { ...m, ...patch } : m)) }));

  const ajouterExamen = (nature: string) => {
    const n = nature.trim();
    if (!n || v.examens.some((e) => e.toLowerCase() === n.toLowerCase())) return;
    setV((x) => ({ ...x, examens: [...x.examens, n] }));
    setExamenSaisi('');
  };

  // Appel d'urgence : les 5 constantes sont exigées par le serveur ; étape où elles se saisissent
  const constantesUrgenceManquantes = () =>
    (
      [
        ['poids', v.poids],
        ['taille', v.taille],
        ['température', v.temperature],
        ['tension artérielle', v.tension],
        ['pouls', v.pouls],
      ] as [string, string | null][]
    )
      .filter(([, val]) => !val?.trim())
      .map(([libelle]) => libelle);
  const constantesEtape = maternite ? 0 : 1;

  // Télé-expertise : « teleexpertise » tant que interne / externe n'est pas choisi, puis refere-interne / refere-externe
  const expertise = v.modeSortie === 'teleexpertise' || v.modeSortie === 'refere-interne' || v.modeSortie === 'refere-externe';
  const issueBase = ISSUES.find((i) => i.id === (expertise ? 'teleexpertise' : v.modeSortie));
  const issueActive = issueBase && expertise && v.modeSortie !== 'teleexpertise' ? { ...issueBase, titre: `Télé-expertise (${v.modeSortie === 'refere-interne' ? 'interne' : 'externe'})` } : issueBase;
  const justificationRequise = v.modeSortie !== 'sortie' && v.modeSortie !== 'hospitalisation';

  const resume = useMemo(
    () => [
      { libelle: 'Motif', valeur: v.motif || '—' },
      prenatal
        ? { libelle: 'Résultat CPN', valeur: pn.resultat_consultation === 'grossesse-risque' ? 'Grossesse à risque' : pn.resultat_consultation === 'grossesse-normale' ? 'Grossesse normale' : 'Non renseigné' }
        : postnatal
          ? { libelle: 'Résultat', valeur: pn.resultat_consultation === 'visite post natale avec complication' ? 'Avec complication' : pn.resultat_consultation ? 'Visite postnatale normale' : 'Non renseigné' }
          : accouchement
            ? {
                libelle: 'Naissance',
                valeur: pn.mort_ne ? `Mort-né (${pn.mort_ne})` : naissance.declarer ? `Déclarée (${naissance.enfants.length || 1} enfant${naissance.enfants.length > 1 ? 's' : ''})` : naissance.declarer === false ? 'Non déclarée' : 'À préciser',
              }
          : { libelle: 'Diagnostic', valeur: v.diagnostic || 'Non renseigné' },
      { libelle: 'Ordonnance', valeur: v.medicaments.length ? `${v.medicaments.length} médicament(s)` : 'Aucune' },
      { libelle: 'Examens', valeur: v.examens.length ? v.examens.join(', ') : 'Aucun' },
      { libelle: 'Arrêt de travail', valeur: v.arret ? `${v.arret.nbJour} jour(s)` : 'Non' },
      ...(etapePersonnel
        ? [{ libelle: 'Personnel consultant', valeur: personnel.nomPrenoms.trim() ? `${personnel.nomPrenoms.trim()} (${personnel.matricule.trim()})` : 'Non renseigné' }]
        : []),
    ],
    [v, prenatal, postnatal, accouchement, pn, naissance, etapePersonnel, personnel],
  );

  /** Vérifie le formulaire puis demande confirmation */
  const demanderFin = () => {
    if (!v.motif.trim()) {
      setEtape(0);
      alerte.attention('Veuillez renseigner le motif de consultation.');
      return;
    }
    if (!maternite && !patientVih && v.cdipRealise === 'Oui') {
      const code = (v.codeDepistage ?? '').trim().toUpperCase();
      if (!code) {
        setEtape(1);
        alerte.attention('Veuillez renseigner le code dépistage client (obligatoire lorsque le CDIP est réalisé).');
        return;
      }
      if (!REGEX_CODE_5225.test(code)) {
        setEtape(1);
        alerte.attention('Format du code dépistage invalide (4 à 5 car. / 1 à 2 car. / 1 à 2 car. / 4 à 5 car.).');
        return;
      }
    }
    // Référence : interne / externe et service obligatoires
    if (v.modeSortie === 'envoi-medecin') {
      const manque = referenceManque(referenceSaisie);
      if (manque) {
        setEtape(E_ISSUE);
        alerte.attention(manque);
        return;
      }
      // Infirmier·ère, interne + médecin choisi : la consultation n'est pas terminée (envoyée au médecin), pas de contrôle des autres étapes
      if (infirmier && referenceEnvoiDirect(referenceSaisie)) {
        setConfirmation(true);
        return;
      }
    }
    if (!v.modeSortie) {
      alerte.attention("Veuillez choisir l'issue de la consultation.");
      return;
    }
    if (accouchement && !fiche?.naissance && !pn.mort_ne) {
      const n = preparerNaissance(pn, naissance);
      if (infirmier && n.declarer) {
        setNaissance(n);
        setEtape(4);
        alerte.attention('La déclaration de naissance doit être faite par un médecin ou une sage-femme : répondez « Non ».');
        return;
      }
      if (n.declarer === null) {
        setNaissance(n);
        setEtape(4);
        alerte.attention('Indiquez si la naissance est déclarée maintenant (certificat de naissance).');
        return;
      }
      if (n.declarer) {
        const manque = !n.date ? 'la date de naissance' : !n.lieu ? 'le lieu de naissance' : n.enfants.some((e) => !e.genre) ? 'le sexe de chaque enfant' : n.enfants.some((e) => !e.heure) ? 'l’heure de naissance de chaque enfant' : null;
        if (manque) {
          setNaissance(n);
          setEtape(4);
          alerte.attention(`Déclaration de naissance : indiquez ${manque}.`);
          return;
        }
      }
    }
    const incomplet = prescriptionsIncompletes();
    if (incomplet) {
      setEtape(E_PRESC);
      alerte.attention(incomplet);
      return;
    }
    const manquePersonnel = personnelIncomplet();
    if (manquePersonnel) {
      setEtape(E_PERSONNEL);
      alerte.attention(manquePersonnel);
      return;
    }
    if (v.modeSortie === 'hospitalisation' && hosp.protocole.length === 0) {
      setEtape(E_ISSUE);
      alerte.attention("Ajoutez au moins un produit au protocole thérapeutique avant d'hospitaliser le patient.");
      return;
    }
    if (v.modeSortie === 'hospitalisation' && hosp.operationActive && !hosp.dateOperation) {
      setEtape(E_ISSUE);
      alerte.attention("Indiquez la date de l'opération prévue.");
      return;
    }
    if (v.modeSortie === 'teleexpertise') {
      setEtape(E_ISSUE);
      alerte.attention('Télé-expertise : précisez si elle est en interne ou en externe.');
      return;
    }
    // Télé-expertise : documents à partager facultatifs (interne comme externe)
    if (v.modeSortie === 'refere-externe' && !serviceExterne) {
      setEtape(E_ISSUE);
      alerte.attention('Télé-expertise en externe : choisissez le service auquel vous l’adressez.');
      return;
    }
    if (expertise && momentReference.urgente === null) {
      setEtape(E_ISSUE);
      alerte.attention('Télé-expertise : choisissez le type de demande (urgente ou programmée).');
      return;
    }
    if (expertise && !momentReferenceValide(momentReference)) {
      setEtape(E_ISSUE);
      alerte.attention('Télé-expertise programmée : choisissez une date et une heure à venir, dans les 48 heures.');
      return;
    }
    if (v.modeSortie === 'refere-interne' && !serviceInterne) {
      setEtape(E_ISSUE);
      alerte.attention('Télé-expertise en interne : choisissez le service auquel vous l’adressez.');
      return;
    }
    // Téléconsultation : interne / externe, service et moment obligatoires ; médecin facultatif
    if (v.modeSortie === 'teleconsultation' && telemedecineManque(tele)) {
      setEtape(E_ISSUE);
      alerte.attention(telemedecineManque(tele)!);
      return;
    }
    if (v.modeSortie === 'urgence') {
      const manque = constantesUrgenceManquantes();
      if (manque.length) {
        setEtape(constantesEtape);
        alerte.attention(`Renseignez toutes les constantes avant l’appel d’urgence (manque : ${manque.join(', ')}).`);
        return;
      }
    }
    if (justificationRequise && !v.justification?.trim()) {
      alerte.attention("Veuillez justifier l'issue de la consultation.");
      return;
    }
    // Télé-expertise reçue : étape « Réponse » — consignes, avis (facultatif) ou documents
    if (etapeResultat && !consignesResultat.trim() && !avisResultat.trim() && piecesResultat.length === 0) {
      setEtape(E_RESULTAT);
      alerte.attention('Réponse : renseignez les consignes au requérant, un avis ou joignez au moins un document.');
      return;
    }
    setConfirmation(true);
  };

  const terminer = async () => {
    if (!fiche) return;
    // Référence en interne avec un médecin choisi : consultation envoyée à ce médecin (non terminée, saisie reprise)
    if (infirmier && v.modeSortie === 'envoi-medecin' && referenceEnvoiDirect(referenceSaisie)) {
      setEnvoi(true);
      try {
        const { modeSortie: _issue, justification: _j, ...saisie } = v;
        const r = await api.envoyerMedecin(fiche.consultation.id, referenceSaisie.medecinId!, { ...saisie, imc: imcCalcule });
        garde.liberer();
        alerte.succes(r.message);
        navigate('/infirmier');
      } catch (e) {
        alerte.echec(`Envoi impossible : ${messageErreur(e)}`);
      } finally {
        setEnvoi(false);
        setConfirmation(false);
      }
      return;
    }
    const { medicaments, examens, arret, ...textes } = v;
    const payload: Record<string, unknown> = {};
    for (const [k, val] of Object.entries({ ...textes, imc: imcCalcule })) if (val !== null && val !== '') payload[k] = val;
    if (patientVih) {
      delete payload.cdipPropose;
      delete payload.cdipRealise;
      delete payload.codeDepistage;
    }
    payload.medicaments = medicaments.map((m) => ({
      ...(m.drugId ? { drugId: m.drugId } : { nom: m.nom, ...(m.unite ? { unite: m.unite } : {}) }),
      ...(m.quantite ? { quantite: m.quantite } : {}),
      ...(m.posologie ? { posologie: m.posologie } : {}),
      ...(m.duree ? { duree: m.duree } : {}),
      ...(m.voie ? { voie: m.voie } : {}),
      ...(m.conseil ? { conseil: m.conseil } : {}),
    }));
    payload.examens = examens;
    if (arret?.dateDebut && arret.dateFin) payload.arret = { dateDebut: arret.dateDebut, dateFin: arret.dateFin, nbJour: arret.nbJour };
    if (etapePersonnel) {
      payload.personnelConsultant = {
        matricule: personnel.matricule.trim(),
        nomPrenoms: personnel.nomPrenoms.trim(),
        contact: personnel.contact,
      };
    }
    // Télé-expertise : service obligatoire ; sans médecin, tous les médecins du service la reçoivent
    if (v.modeSortie === 'refere-interne' && serviceInterne) {
      payload.referenceServiceHospitalId = serviceInterne;
      if (medecinReference) payload.medecinReferenceId = medecinReference;
      Object.assign(payload, momentPayload(momentReference));
    }
    if (v.modeSortie === 'refere-externe' && serviceExterne) {
      payload.referenceServiceId = serviceExterne;
      if (hopitalExterne) payload.referenceHopitalId = hopitalExterne;
      if (hopitalExterne && medecinExterne) payload.medecinReferenceId = medecinExterne;
      payload.externeHorsDistrict = expertiseHorsDistrict;
      Object.assign(payload, momentPayload(momentReference));
    }
    if (v.modeSortie === 'teleconsultation') Object.assign(payload, telemedecinePayload(tele));
    // Appel d'urgence : service appelé (sinon tous les services)
    if (v.modeSortie === 'urgence' && urgenceService) payload.urgenceServiceId = urgenceService;
    // Référence du patient (infirmier·ère) : issue « reference », interne / externe (remplace « envoi-medecin »)
    if (v.modeSortie === 'envoi-medecin') Object.assign(payload, referencePayload(referenceSaisie));
    if (maternite) payload.maternite = pn;
    if (accouchement && !fiche.naissance && naissance.declarer && !pn.mort_ne) {
      payload.naissance = {
        date: naissance.date,
        lieu: naissance.lieu,
        ...(naissance.observations.trim() ? { observations: naissance.observations.trim() } : {}),
        enfants: naissance.enfants.map((e) => ({ genre: e.genre, heure: e.heure, etat: e.etat, ...(e.prenom.trim() ? { prenom: e.prenom.trim() } : {}) })),
      };
      payload.maternite = { ...pn, fiche_renseignee: 'Oui', fiche_rens_complet: 'Oui' };
    }
    if (v.modeSortie === 'hospitalisation') {
      const nonVide = (x: string | null | undefined) => (x && x.trim() ? x.trim() : undefined);
      payload.hospitalisation = {
        diagnostic: nonVide(hosp.diagnostic),
        analyseMedical: nonVide(hosp.analyseMedical),
        sonde: hosp.sonde ?? undefined,
        oxygenotherapie: hosp.oxygenotherapie ?? undefined,
        volume: nonVide(hosp.volume),
        regime: hosp.regimeActif ? nonVide(hosp.regime) : undefined,
        dateOperation: hosp.operationActive ? nonVide(hosp.dateOperation) : undefined,
        bedId: hosp.bedId ?? undefined,
        infirmierId: hosp.infirmierId ?? undefined,
        protocole: hosp.protocole.map((l) => ({
          nom: l.nom,
          unite: l.unite,
          quantite: l.quantite,
          posologie: nonVide(l.posologie),
          voie: nonVide(l.voie),
          heures: l.heures,
        })),
      };
    }

    setEnvoi(true);
    try {
      const res = await api.enregistrer(fiche.consultation.id, payload as never);
      garde.liberer();
      alerte.succes(res.message);
      // Référence du patient : la fiche de référence s'ouvre, prête à imprimer pour le patient
      if (res.referencePatient) {
        navigate(`${infirmier ? '/infirmier' : '/medecin'}/consultations/reference/${res.referencePatient.id}?imprimer=1`);
        return;
      }
      // Appel d'urgence : l'appel vidéo s'ouvre, puis la fiche de l'urgence (rejoindre / relancer l'appel)
      if (res.appel && res.consultationSuivante) {
        ouvrirAppelVideo(res.appel);
        // Infirmier·ère : fiche de l'urgence ; médecin : sa Télémédecine (le médecin qui décroche reprend la consultation)
        navigate(infirmier ? `/infirmier/consultations/formulaire/${res.consultationSuivante}` : '/medecin/telemedecine');
        return;
      }
      // Accouchement avec déclaration : le certificat de naissance s'ouvre, prêt à imprimer
      if (res.declarationNaissance) {
        navigate(`/medecin/declarations/naissances/${res.declarationNaissance.id}?imprimer=1`);
        return;
      }
      // Télé-expertise reçue, résultat à fournir (étape « Résultat ») : envoyé au requérant juste après la consultation
      if (etapeResultat && fiche.expertiseRecue) {
        const origineId = fiche.expertiseRecue.origineId;
        try {
          const fd = new FormData();
          if (consignesResultat.trim()) fd.append('conduite', consignesResultat.trim());
          if (avisResultat.trim()) fd.append('avis', avisResultat.trim());
          for (const p of piecesResultat) {
            fd.append('fichiers', p.fichier);
            fd.append('libelles', p.libelle);
          }
          const r = await apiReferes(infirmier ? 'infirmier' : 'medecin').envoyerResultat(origineId, fd);
          alerte.succes(`Consultation terminée. ${r.message}`);
        } catch (err) {
          alerte.echec(`La consultation est terminée, mais la réponse n’a pas pu être envoyée : ${messageErreur(err)}. Joignez-le depuis cette page.`);
        }
        // Page du résultat : envoyé (documents complétables), ou à renvoyer en cas d'échec
        navigate(`${infirmier ? '/infirmier' : '/medecin'}/referes/${origineId}/resultat`);
        return;
      }
      const reference = v.modeSortie === 'refere-interne' || v.modeSortie === 'refere-externe';
      const avecDocuments = v.modeSortie === 'sortie' || reference || v.modeSortie === 'teleconsultation' || v.modeSortie === 'envoi-medecin';
      let piecesEnvoyees = false;
      if (avecDocuments && pieces.length) {
        try {
          const identiteInitiale = etapePersonnel
            ? { matricule: personnel.matricule.trim(), contact: personnel.contact, nomPrenoms: personnel.nomPrenoms.trim() }
            : undefined;
          const r = await envoyerPieces(api, fiche.consultation.id, pieces, identiteInitiale);
          alerte.succes(`Consultation enregistrée. ${r.message}`);
          setPieces([]);
          piecesEnvoyees = true;
        } catch (err) {
          alerte.echec(`La consultation est enregistrée, mais les documents n’ont pas pu être joints : ${messageErreur(err)}. Vous pouvez les ajouter depuis la fiche.`);
        }
      }
      if (reference || piecesEnvoyees || v.medicaments.length || v.examens.length || v.arret) {
        // Des documents ont été prescrits : la fiche se recharge en lecture avec les boutons de téléchargement
        setEtape(0);
        setRechargement((x) => x + 1);
        haut.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        navigate(infirmier ? '/infirmier/consultations/historique' : v.modeSortie === 'hospitalisation' ? '/medecin/hospitalisation/en-attente' : '/medecin/consultations/nouvelles');
      }
    } catch (e) {
      alerte.echec(`Enregistrement impossible : ${messageErreur(e)}`);
    } finally {
      setEnvoi(false);
      setConfirmation(false);
    }
  };

  // Garde de sortie : consultation ouverte (« Consulter » ou avec brouillon d'étapes), pas encore terminée
  // (exclut les dossiers reçus par envoi médecin, télé-expertise ou référence)
  const gardeActive =
    (annulable || brouillonSauvegarde) &&
    !!fiche &&
    !fiche.lecture &&
    !envoi &&
    !fiche.envoiMedecin &&
    !fiche.expertiseRecue &&
    !fiche.repriseReference;
  const gardeSortie = useGardeSortie(gardeActive);
  const garde = { ...gardeSortie, actif: gardeActive };

  const executerAvecVerification = (titre: string, action: (identite: PersonnelConsultant | null) => void | Promise<void>) => {
    if (fiche?.compteService) {
      setVerifEnAttente({ titre, suite: (identite) => action(identite) });
      return;
    }
    void action(null);
  };

  const ouvrirEditionIssue = () => {
    executerAvecVerification('Modifier l’issue / Transférer le dossier', (identite) => {
      setIdentiteVerifiee(identite);
      setEditionIssue(true);
      setV((x) => ({ ...x, modeSortie: 'teleexpertise', justification: '' }));
      setPieces([]);
      setServiceInterne(null);
      setMedecinReference(null);
      setServiceExterne(null);
      setHopitalExterne(null);
      setMedecinExterne(null);
      setExpertiseHorsDistrict(false);
      setMomentReference(momentReferenceVide());
      setTele(telemedecineVide());
      setReferenceSaisie(referenceVide());
      setEtape(E_ISSUE);
      haut.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const annulerEditionIssue = () => {
    setEditionIssue(false);
    setIdentiteVerifiee(null);
    setPieces([]);
    if (fiche) {
      setV((x) => ({
        ...x,
        modeSortie: fiche.valeurs.modeSortie === 'reference' ? 'envoi-medecin' : (fiche.valeurs.modeSortie ?? 'sortie'),
        justification: fiche.valeurs.justification ?? null,
      }));
    }
  };

  const validerModificationIssue = async () => {
    if (!fiche) return;
    if (v.modeSortie === 'envoi-medecin') {
      const manque = referenceManque(referenceSaisie);
      if (manque) return void alerte.attention(manque);
    } else if (v.modeSortie === 'teleconsultation') {
      const manque = telemedecineManque(tele);
      if (manque) return void alerte.attention(manque);
    } else if (v.modeSortie === 'teleexpertise') {
      return void alerte.attention('Télé-expertise : précisez si elle est en interne ou en externe.');
    } else if (v.modeSortie === 'refere-interne') {
      if (!serviceInterne) return void alerte.attention('Télé-expertise en interne : choisissez le service auquel vous l’adressez.');
      if (momentReference.urgente === null) return void alerte.attention('Télé-expertise : choisissez le type de demande (urgente ou programmée).');
      if (!momentReferenceValide(momentReference)) return void alerte.attention('Télé-expertise programmée : choisissez une date et une heure à venir, dans les 48 heures.');
    } else if (v.modeSortie === 'refere-externe') {
      if (!serviceExterne) return void alerte.attention('Télé-expertise en externe : choisissez le service auquel vous l’adressez.');
      if (momentReference.urgente === null) return void alerte.attention('Télé-expertise : choisissez le type de demande (urgente ou programmée).');
      if (!momentReferenceValide(momentReference)) return void alerte.attention('Télé-expertise programmée : choisissez une date et une heure à venir, dans les 48 heures.');
    } else {
      return void alerte.attention('Choisissez Référence, Télé-expertise ou Téléconsultation.');
    }

    if (!v.justification?.trim()) {
      return void alerte.attention('Veuillez justifier le transfert du dossier.');
    }

    const payload: Record<string, unknown> = {
      modeSortie: v.modeSortie,
      justification: v.justification.trim(),
    };
    if (v.modeSortie === 'refere-interne' && serviceInterne) {
      payload.referenceServiceHospitalId = serviceInterne;
      if (medecinReference) payload.medecinReferenceId = medecinReference;
      Object.assign(payload, momentPayload(momentReference));
    }
    if (v.modeSortie === 'refere-externe' && serviceExterne) {
      payload.referenceServiceId = serviceExterne;
      if (hopitalExterne) payload.referenceHopitalId = hopitalExterne;
      if (hopitalExterne && medecinExterne) payload.medecinReferenceId = medecinExterne;
      payload.externeHorsDistrict = expertiseHorsDistrict;
      Object.assign(payload, momentPayload(momentReference));
    }
    if (v.modeSortie === 'teleconsultation') Object.assign(payload, telemedecinePayload(tele));
    if (v.modeSortie === 'envoi-medecin') Object.assign(payload, referencePayload(referenceSaisie));

    setEnvoi(true);
    try {
      const res = await api.modifierIssue(fiche.consultation.id, payload, identiteVerifiee);
      const estAvecDocs = v.modeSortie === 'refere-interne' || v.modeSortie === 'refere-externe' || v.modeSortie === 'teleconsultation' || v.modeSortie === 'envoi-medecin';
      if (estAvecDocs && pieces.length) {
        try {
          await envoyerPieces(api, fiche.consultation.id, pieces, identiteVerifiee);
          setPieces([]);
        } catch (err) {
          alerte.echec(`Transfert enregistré, mais les documents n’ont pas pu être joints : ${messageErreur(err)}`);
        }
      }
      alerte.succes(res.message);
      setEditionIssue(false);
      setIdentiteVerifiee(null);
      if (res.referencePatient) {
        navigate(`${infirmier ? '/infirmier' : '/medecin'}/consultations/reference/${res.referencePatient.id}?imprimer=1`);
        return;
      }
      setRechargement((x) => x + 1);
    } catch (e) {
      alerte.echec(`Transfert impossible : ${messageErreur(e)}`);
    } finally {
      setEnvoi(false);
    }
  };

  const entete = (
    <header className={c.entete}>
      <div>
        <p className={c.surtitre}>Consultations · {lecture ? 'Fiche' : 'Consultation en cours'}</p>
        <h1 className={c.titre}>{prenatal ? 'Consultation prénatale (CPN)' : postnatal ? 'Consultation postnatale' : accouchement ? 'Accouchement' : 'Consultation curative'}</h1>
      </div>
      <div className={c.boutons}>
        {fiche?.expertiseRecue && (
          <Link to={`${infirmier ? '/infirmier' : '/medecin'}/referes/${fiche.expertiseRecue.origineId}/resume`} className={c.secondaire}>
            <FaFilePdf aria-hidden="true" /> Résumé
          </Link>
        )}
        {lecture && fiche?.peutModifierIssue && !editionIssue && (
          <button type="button" className={c.principal} onClick={ouvrirEditionIssue}>
            <FaShareSquare aria-hidden="true" /> Transférer le dossier
          </button>
        )}
        <button type="button" className={c.secondaire} onClick={() => (garde.actif ? garde.demanderSortie() : navigate(-1))}>
          <FaArrowLeft aria-hidden="true" /> Retour
        </button>
      </div>
    </header>
  );

  if (!fiche) {
    return (
      <div className={c.page}>
        {entete}
        <section className={c.bloc}>
          <p className={c.vide}>{erreur ? 'Consultation introuvable.' : 'Chargement de la consultation…'}</p>
        </section>
      </div>
    );
  }

  const { patient, consultation } = fiche;
  const constantes: { k: CleTexte; libelle: string; unite: string; auto?: boolean }[] = [
    { k: 'tension', libelle: 'Tension artérielle', unite: 'mmHg' },
    { k: 'temperature', libelle: 'Température', unite: '°C' },
    { k: 'pouls', libelle: 'Pouls', unite: 'bpm' },
    { k: 'saturation', libelle: 'Saturation O₂', unite: '%' },
    { k: 'poids', libelle: 'Poids', unite: 'kg' },
    { k: 'taille', libelle: 'Taille', unite: 'cm' },
    { k: 'imc', libelle: 'IMC (calculé)', unite: 'kg/m²', auto: true },
    { k: 'frequenceRespiratoire', libelle: 'Fréq. respiratoire', unite: 'c/min' },
    { k: 'glycemieAJeun', libelle: 'Glycémie à jeun', unite: 'g/l' },
    { k: 'glycemieNonAJeun', libelle: 'Glycémie non à jeun', unite: 'g/l' },
    { k: 'perimetreBrachial', libelle: 'Périmètre brachial', unite: 'cm' },
    { k: 'perimetreCranien', libelle: 'Périmètre crânien', unite: 'cm' },
  ];

  return (
    <div className={c.page} ref={haut}>
      {entete}

      {lecture && (
        <p className={s.bandeauLecture}>
          <FaCheck aria-hidden="true" /> Consultation terminée : cette fiche est en consultation seule.
          {consultation.hospitalisation && ` Hospitalisation ${consultation.hospitalisation.code}.`}
          {fiche.naissance && (
            <Link to={`/medecin/declarations/naissances/${fiche.naissance.id}?imprimer=1`} className={s.lienCertificat}>
              Certificat de naissance {fiche.naissance.reference}
            </Link>
          )}
        </p>
      )}

      <div className={s.grille}>
        <div className={s.principal}>
          {/* --- Étapes --- */}
          <nav
            className={`${c.bloc} ${s.etapes} ${accouchement ? s.etapesSept : maternite ? s.etapesCinq : ''}`}
            style={{ '--nb-etapes': etapes.length } as React.CSSProperties}
            aria-label="Étapes de la consultation"
          >
            {etapes.map((e, i) => (
              <button key={e.titre} type="button" className={`${s.etape} ${i === etape ? s.etapeActive : ''} ${i < etape ? s.etapeFaite : ''}`} onClick={() => allerA(i)} aria-current={i === etape ? 'step' : undefined}>
                <span className={s.etapeNumero}>{i < etape ? <FaCheck aria-hidden="true" /> : i + 1}</span>
                <span>
                  <strong>{e.titre}</strong>
                  <small>{e.detail}</small>
                </span>
              </button>
            ))}
          </nav>

          <fieldset className={s.verrou} disabled={lecture && !(etape === E_ISSUE && editionIssue)}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.section key={etape} className={c.bloc} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.2 }}>
                {/* ================= 1. ANAMNÈSE ================= */}
                {etape === 0 && (
                  <div className={s.sections}>
                    <div className={s.titreEtape}>
                      <FaClipboardList aria-hidden="true" />
                      <div>
                        <h2>Anamnèse</h2>
                        <p>Motif de la visite et antécédents du patient.</p>
                      </div>
                    </div>

                    <label className={s.champ}>
                      <span>
                        Motif de consultation <em>*</em>
                      </span>
                      <textarea rows={3} placeholder="Plaintes du patient, depuis quand…" {...champ('motif')} />
                    </label>

                    <div>
                      <h3 className={s.sousTitre}>Antécédents médicaux</h3>
                      <div className={s.grilleChoix}>
                        {(
                          [
                            ['hta', 'HTA'],
                            ['alcool', 'Alcool'],
                            ['tabac', 'Tabac'],
                            ['drepanocytaire', 'Drépanocytaire'],
                            ['traitementMedicamenteux', 'Traitement en cours'],
                            ['antecedentMedical', 'Autres antécédents'],
                          ] as [CleTexte, string][]
                        ).map(([k, l]) => (
                          <div key={k} className={s.ligneChoix}>
                            <span>{l}</span>
                            <Choix nom={l} valeur={v[k] as string | null} options={['Oui', 'Non']} onChange={maj(k)} />
                          </div>
                        ))}
                      </div>
                      <div className={s.deuxColonnes}>
                        {v.traitementMedicamenteux === 'Oui' && (
                          <label className={s.champ}>
                            <span>Traitements antérieurs / en cours</span>
                            <textarea rows={2} {...champ('traitementAnterieur')} />
                          </label>
                        )}
                        {v.antecedentMedical === 'Oui' && (
                          <label className={s.champ}>
                            <span>Précisez les antécédents médicaux</span>
                            <textarea rows={2} {...champ('autreAntecedentMedical')} />
                          </label>
                        )}
                      </div>
                    </div>

                    <div>
                      <h3 className={s.sousTitre}>Antécédents chirurgicaux</h3>
                      <div className={s.ligneChoix}>
                        <span>Opération déjà subie ?</span>
                        <Choix nom="Opération" valeur={v.antecedentChirurgical} options={['Oui', 'Non']} onChange={maj('antecedentChirurgical')} />
                      </div>
                      {v.antecedentChirurgical === 'Oui' && (
                        <div className={s.deuxColonnes}>
                          <label className={s.champ}>
                            <span>Opération effectuée</span>
                            <select {...champ('nomOperation')}>
                              <option value="">— Sélectionner —</option>
                              {OPERATIONS.map((o) => (
                                <option key={o}>{o}</option>
                              ))}
                              {v.nomOperation && !OPERATIONS.includes(v.nomOperation) && <option>{v.nomOperation}</option>}
                            </select>
                          </label>
                          <label className={s.champ}>
                            <span>Autres antécédents chirurgicaux</span>
                            <input {...champ('autreAntecedentChirurgical')} />
                          </label>
                        </div>
                      )}
                    </div>

                    {feminin && (
                      <div>
                        <h3 className={s.sousTitre}>Grossesse</h3>
                        <div className={s.ligneChoix}>
                          <span>Grossesse en cours ?</span>
                          <Choix nom="Grossesse" valeur={v.grossesse} options={['Oui', 'Non']} onChange={maj('grossesse')} />
                        </div>
                        {v.grossesse === 'Oui' && (
                          <div className={s.deuxColonnes}>
                            <label className={s.champ}>
                              <span>Date des dernières règles (DDR)</span>
                              <input type="date" {...champ('ddr')} />
                            </label>
                            <label className={s.champ}>
                              <span>Description</span>
                              <input placeholder="Terme, suivi…" {...champ('descriptionGrossesse')} />
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* ================= 2. EXAMEN CLINIQUE ================= */}
                {!maternite && etape === 1 && (
                  <div className={s.sections}>
                    <div className={s.titreEtape}>
                      <FaStethoscope aria-hidden="true" />
                      <div>
                        <h2>Examen clinique</h2>
                        <p>Les constantes prises par l’infirmier sont déjà reportées ; complétez si besoin.</p>
                      </div>
                    </div>

                    <div className={s.constantes}>
                      {constantes.map((k) => {
                        // État de la constante (Normal(e), Fièvre, Élevée…) ; l'IMC est celui calculé
                        const repere = REPERES[k.k]?.(k.k === 'imc' ? imcCalcule : (v[k.k] as string | null));
                        return (
                          <label key={k.k} className={`${s.constante} ${v[k.k] ? s.constanteRemplie : ''}`}>
                            <small>{k.libelle}</small>
                            <span>
                              <input inputMode={k.k === 'tension' ? 'text' : 'decimal'} readOnly={k.auto} placeholder="—" {...champ(k.k)} />
                              <em>{k.unite}</em>
                            </span>
                            {REPERES[k.k] && (
                              <span className={s.repere}>
                                {repere ? <span className={`${s.repereBadge} ${s[`repere_${repere.ton}`]}`}>{repere.libelle}</span> : <span className={s.repereVide}>—</span>}
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                    <p className={s.note}>Les états (normale, fièvre, élevée…) sont des repères indicatifs, pour un adulte.</p>

                    <div className={s.deuxColonnes}>
                      <label className={s.champ}>
                        <span>Examen physique</span>
                        <textarea rows={4} placeholder="Observations à l’examen…" {...champ('examenPhysique')} />
                      </label>
                      <label className={s.champ}>
                        <span>Diagnostic retenu</span>
                        <textarea rows={4} placeholder="Diagnostic principal…" {...champ('diagnostic')} />
                      </label>
                    </div>
                    <label className={s.champ}>
                      <span>Autres pathologies associées</span>
                      <input {...champ('autresPathologies')} />
                    </label>

                    <div>
                      <h3 className={s.sousTitre}>Examens complémentaires & dépistages</h3>
                      <div className={s.grilleChoix}>
                        <div className={s.ligneChoix}>
                          <span>TDR paludisme</span>
                          <Choix nom="TDR paludisme" valeur={v.tdrPaludisme} options={['Positif', 'Négatif', 'Non réalisé']} onChange={maj('tdrPaludisme')} />
                        </div>
                        <div className={s.ligneChoix}>
                          <span>Goutte épaisse</span>
                          <Choix nom="Goutte épaisse" valeur={v.goutteEpaisse} options={['Positive', 'Négative', 'Non réalisé']} onChange={maj('goutteEpaisse')} />
                        </div>
                        <div className={s.ligneChoix}>
                          <span>Recherche de tuberculose</span>
                          <Choix nom="Tuberculose" valeur={v.tuberculose} options={['Oui', 'Non', 'NA']} onChange={maj('tuberculose')} />
                        </div>
                        {!patientVih && (
                          <>
                            <div className={s.ligneChoix}>
                              <span>CDIP proposé</span>
                              <Choix nom="CDIP proposé" valeur={v.cdipPropose} options={['Oui', 'Non', 'NA']} onChange={maj('cdipPropose')} />
                            </div>
                            <div className={s.ligneChoix}>
                              <span>CDIP réalisé</span>
                              <Choix
                                nom="CDIP réalisé"
                                valeur={v.cdipRealise}
                                options={['Oui', 'Non', 'NA']}
                                onChange={(val) => setV((x) => ({ ...x, cdipRealise: val, ...(val !== 'Oui' ? { codeDepistage: null } : {}) }))}
                              />
                            </div>
                          </>
                        )}
                        <div className={s.ligneChoix}>
                          <span>MILDA éligible</span>
                          <Choix nom="MILDA éligible" valeur={v.mildaEligible} options={['Oui', 'Non', 'NA']} onChange={maj('mildaEligible')} />
                        </div>
                        <div className={s.ligneChoix}>
                          <span>MILDA remise</span>
                          <Choix nom="MILDA remise" valeur={v.mildaRemise} options={['Oui', 'Non', 'NA']} onChange={maj('mildaRemise')} />
                        </div>
                        {!patientVih && v.cdipRealise === 'Oui' && (
                          <label className={`${s.ligneChoix} ${s.ligneSaisie}`}>
                            <span>
                              Code dépistage client <em className={s.requis}>*</em>
                            </span>
                            <input
                              value={v.codeDepistage ?? ''}
                              onChange={(e) => maj('codeDepistage')(formaterCode5225(e.target.value, v.codeDepistage ?? ''))}
                              maxLength={17}
                              placeholder="Ex. 00000/XX/00/00000"
                              required
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* ================= 3. PRESCRIPTIONS ================= */}
                {etape === E_PRESC && (
                  <div className={s.sections}>
                    <div className={s.titreEtape}>
                      <FaPills aria-hidden="true" />
                      <div>
                        <h2>Prescriptions</h2>
                        <p>Indiquez d’abord, pour chaque document, s’il faut le prescrire.</p>
                      </div>
                    </div>

                    {/* Les trois questions, sur la même ligne */}
                    <div className={s.questionsDocs}>
                      {DOCUMENTS.map((d) => (
                        <div key={d.id} className={`${s.questionDoc} ${prescrire[d.id] ? s.questionOui : ''} ${prescrire[d.id] === null ? s.questionAttente : ''}`}>
                          <span className={s.questionTitre}>
                            <span className={s.questionIcone}>
                              <d.icone aria-hidden="true" />
                            </span>
                            <span>
                              <strong>{d.titre}</strong>
                              <small>{d.detail}</small>
                            </span>
                          </span>
                          <span className={s.questionChoix}>
                            <small>Prescrire ?</small>
                            <Choix
                              nom={`Prescrire : ${d.titre}`}
                              valeur={prescrire[d.id] === null ? null : prescrire[d.id] ? 'Oui' : 'Non'}
                              options={['Oui', 'Non']}
                              onChange={(o) => choisirDocument(d.id, o === null ? null : o === 'Oui')}
                            />
                          </span>
                        </div>
                      ))}
                    </div>

                    {DOCUMENTS.every((d) => prescrire[d.id] === false) && <p className={s.note}>Aucun document prescrit pour cette consultation.</p>}

                    {/* Examens */}
                    {prescrire.examens && (
                      <div>
                        <h3 className={s.sousTitre}>
                          <FaFlask aria-hidden="true" /> Bulletin d’examens
                        </h3>
                        {!lecture && (
                          <>
                            <div className={s.ajoutExamen}>
                              <input
                                value={examenSaisi}
                                onChange={(e) => setExamenSaisi(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    ajouterExamen(examenSaisi);
                                  }
                                }}
                                placeholder="Nature de l’examen…"
                                aria-label="Nature de l'examen"
                              />
                              <button type="button" className={c.secondaire} onClick={() => ajouterExamen(examenSaisi)}>
                                <FaPlus aria-hidden="true" /> Ajouter
                              </button>
                            </div>
                            <div className={s.suggestions}>
                              {EXAMENS_COURANTS.filter((e) => !v.examens.includes(e)).map((e) => (
                                <button key={e} type="button" onClick={() => ajouterExamen(e)}>
                                  + {e}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                        {v.examens.length === 0 ? (
                          <p className={s.note}>Aucun examen demandé.</p>
                        ) : (
                          <div className={s.puces}>
                            {v.examens.map((e) => (
                              <span key={e} className={s.puce}>
                                {e}
                                {!lecture && (
                                  <button type="button" onClick={() => setV((x) => ({ ...x, examens: x.examens.filter((y) => y !== e) }))} aria-label={`Retirer ${e}`}>
                                    <FaTimes />
                                  </button>
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Arrêt de travail */}
                    {prescrire.arret && v.arret && (
                      <div>
                        <h3 className={s.sousTitre}>
                          <FaNotesMedical aria-hidden="true" /> Arrêt de travail
                        </h3>
                        {v.arret && (
                          <div className={s.troisColonnes}>
                            <label className={s.champ}>
                              <span>Début</span>
                              <input
                                type="date"
                                value={v.arret.dateDebut ?? ''}
                                onChange={(e) => setV((x) => ({ ...x, arret: { ...x.arret!, dateDebut: e.target.value, dateFin: ajouterJours(e.target.value, x.arret!.nbJour) } }))}
                              />
                            </label>
                            <label className={s.champ}>
                              <span>Nombre de jours</span>
                              <input
                                type="number"
                                min={1}
                                value={v.arret.nbJour}
                                onChange={(e) => {
                                  const n = Math.max(1, Number(e.target.value) || 1);
                                  setV((x) => ({ ...x, arret: { ...x.arret!, nbJour: n, dateFin: ajouterJours(x.arret!.dateDebut ?? aujourdhui(), n) } }));
                                }}
                              />
                            </label>
                            <label className={s.champ}>
                              <span>Fin (calculée)</span>
                              <input type="date" value={v.arret.dateFin ?? ''} readOnly />
                            </label>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Ordonnance */}
                    {prescrire.ordonnance && (
                      <div>
                        <h3 className={s.sousTitre}>
                          <FaPills aria-hidden="true" /> Ordonnance
                        </h3>
                        {!lecture && (
                          <div className={s.rechercheMedicament}>
                            <label className={s.recherche}>
                              <FaSearch aria-hidden="true" />
                              <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Rechercher un médicament (2 lettres minimum)…" aria-label="Rechercher un médicament" />
                              {chercheEnCours && <small>…</small>}
                            </label>
                            {recherche.trim().length >= 2 && !chercheEnCours && (
                              <ul className={s.resultats}>
                                {resultats.map((r) => (
                                  <li key={r.id}>
                                    <button type="button" onClick={() => ajouterMedicament(r)}>
                                      <span>{r.nom}</span>
                                      {r.unite && <small>{r.unite}</small>}
                                      <FaPlus aria-hidden="true" />
                                    </button>
                                  </li>
                                ))}
                                {/* Médicament absent de la liste : on l'ajoute tel que saisi */}
                                {!resultats.some((r) => r.nom.trim().toLowerCase() === recherche.trim().toLowerCase()) && (
                                  <li>
                                    <button type="button" className={s.saisieLibre} onClick={() => ajouterMedicament({ id: null, nom: recherche.trim(), unite: null })}>
                                      <FaPlus aria-hidden="true" />
                                      <span>
                                        Ajouter « <strong>{recherche.trim()}</strong> »
                                      </span>
                                      <small>{resultats.length ? 'absent de la liste' : 'aucun résultat dans la liste'}</small>
                                    </button>
                                  </li>
                                )}
                              </ul>
                            )}
                          </div>
                        )}
                        {v.medicaments.length === 0 ? (
                          <p className={s.note}>Aucun médicament prescrit.</p>
                        ) : (
                          <ul className={s.medicaments}>
                            {v.medicaments.map((m, i) => {
                              const cleMed = `${m.drugId ?? 'saisi'}-${m.nom}`;
                              const estAutre = !!voieAutre[cleMed] || (!!m.voie && !VOIES_ADMINISTRATION.includes(m.voie));
                              return (
                              <li key={cleMed}>
                                <div className={s.medicamentNom}>
                                  <strong>{m.nom}</strong>
                                  {!lecture && (
                                    <button
                                      type="button"
                                      className={s.retirer}
                                      onClick={() => {
                                        setV((x) => ({ ...x, medicaments: x.medicaments.filter((_, j) => j !== i) }));
                                        setVoieAutre((x) => {
                                          const n = { ...x };
                                          delete n[cleMed];
                                          return n;
                                        });
                                      }}
                                      aria-label={`Retirer ${m.nom}`}
                                    >
                                      <FaTimes />
                                    </button>
                                  )}
                                </div>
                                <div className={s.medicamentChamps}>
                                  <label>
                                    <small>Posologie</small>
                                    <input value={m.posologie ?? ''} onChange={(e) => majMedicament(i, { posologie: e.target.value || null })} placeholder="1 cp × 3 / jour" />
                                  </label>
                                  <label>
                                    <small>Durée</small>
                                    <input value={m.duree ?? ''} onChange={(e) => majMedicament(i, { duree: e.target.value || null })} placeholder="5 jours" />
                                  </label>
                                  <label>
                                    <small>Quantité (Unité de la forme galénique)</small>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={m.quantite ?? ''}
                                      placeholder="Ex. 2"
                                      onChange={(e) => {
                                        const brut = e.target.value.replace(/\D/g, '');
                                        const n = brut ? parseInt(brut, 10) : null;
                                        majMedicament(i, { quantite: n && n > 0 ? n : null });
                                      }}
                                    />
                                  </label>
                                  <label>
                                    <small>Voie</small>
                                    <select
                                      value={estAutre ? 'Autre' : (m.voie ?? '')}
                                      onChange={(e) => {
                                        if (e.target.value === 'Autre') {
                                          setVoieAutre((x) => ({ ...x, [cleMed]: true }));
                                          majMedicament(i, { voie: null });
                                        } else {
                                          setVoieAutre((x) => ({ ...x, [cleMed]: false }));
                                          majMedicament(i, { voie: e.target.value || null });
                                        }
                                      }}
                                    >
                                      <option value="">—</option>
                                      {VOIES_ADMINISTRATION.map((o) => (
                                        <option key={o}>{o}</option>
                                      ))}
                                      <option value="Autre">Autre</option>
                                    </select>
                                    {estAutre && (
                                      <input
                                        value={m.voie ?? ''}
                                        onChange={(e) => majMedicament(i, { voie: e.target.value || null })}
                                        placeholder="Précisez la voie…"
                                        aria-label="Précisez la voie d'administration"
                                        maxLength={191}
                                        autoFocus={!lecture}
                                      />
                                    )}
                                  </label>
                                </div>
                              </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* Images et documents joints par le médecin / agent requérant */}
                    {(fiche.documentsRequerant?.length ?? 0) > 0 && (
                      <div className={s.carteDoc}>
                        <DocumentsRequerant consultationId={fiche.consultation.id} documents={fiche.documentsRequerant!} />
                      </div>
                    )}
                  </div>
                )}

                {/* ================= PERSONNEL CONSULTANT (compte de service) ================= */}
                {etapePersonnel && etape === E_PERSONNEL && (
                  <div className={s.sections}>
                    <div className={s.titreEtape}>
                      <FaUserMd aria-hidden="true" />
                      <div>
                        <h2>Personnel réalisant la consultation</h2>
                        <p>Identifiez le personnel de santé qui effectue cette consultation sur ce compte de service.</p>
                      </div>
                    </div>

                    <div className={s.deuxColonnes}>
                      <label className={s.champ}>
                        <span>
                          Matricule <em className={s.requis}>*</em>
                        </span>
                        <input
                          maxLength={50}
                          placeholder="Ex. MG204783"
                          value={personnel.matricule}
                          onChange={(e) => setPersonnel((p) => ({ ...p, matricule: e.target.value.replace(/[^A-Za-z0-9-]/g, '') }))}
                          readOnly={lecture}
                        />
                      </label>
                      <label className={s.champ}>
                        <span>
                          Contact <em className={s.requis}>*</em>
                        </span>
                        <input
                          inputMode="numeric"
                          maxLength={10}
                          placeholder="0700000000"
                          value={personnel.contact}
                          onChange={(e) => setPersonnel((p) => ({ ...p, contact: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                          readOnly={lecture}
                        />
                      </label>
                    </div>

                    <label className={s.champ}>
                      <span>
                        Nom et prénoms <em className={s.requis}>*</em>
                      </span>
                      <input
                        maxLength={191}
                        placeholder="Ex. Dr Kouassi Aya Marie"
                        value={personnel.nomPrenoms}
                        onChange={(e) => setPersonnel((p) => ({ ...p, nomPrenoms: e.target.value }))}
                        readOnly={lecture}
                      />
                    </label>
                  </div>
                )}

                {/* ================= 4. ISSUE ================= */}
                {etape === E_ISSUE && (
                  <div className={s.sections}>
                    <div className={s.titreEtape}>
                      <FaDoorOpen aria-hidden="true" />
                      <div>
                        <h2>{editionIssue ? 'Modifier l’issue · Transférer le dossier' : 'Issue de la consultation'}</h2>
                        <p>
                          {editionIssue
                            ? 'Choisissez la destination du transfert (référence, télé-expertise ou téléconsultation).'
                            : 'Que devient le patient à la fin de la consultation ?'}
                        </p>
                      </div>
                    </div>

                    <div className={s.issues} role="radiogroup" aria-label="Issue de la consultation">
                      {/* « Hospitalisation » retirée des issues (médecin comme infirmier·ère) ; en transfert ultérieur : Référence, Télé-expertise ou Téléconsultation */}
                      {ISSUES.filter((i) =>
                        editionIssue
                          ? ['envoi-medecin', 'teleexpertise', 'teleconsultation'].includes(i.id)
                          : (lecture && v.modeSortie === i.id) || i.id !== 'hospitalisation',
                      )
                        .map((i) => (!infirmier && i.id === 'urgence' ? { ...i, detail: 'Les médecins de votre service, dans le réseau des hôpitaux utilisant GEMMA, sont appelés' } : i))
                        .map((i) => {
                        const actif = i.id === 'teleexpertise' ? expertise : v.modeSortie === i.id;
                        return (
                          <button
                            key={i.id}
                            type="button"
                            role="radio"
                            aria-checked={actif}
                            className={`${s.issue} ${s[`ton_${i.ton}`]} ${actif ? s.issueActive : ''}`}
                            // Télé-expertise déjà choisie : on garde interne / externe
                            onClick={() => setV((x) => (i.id === 'teleexpertise' && expertise ? x : { ...x, modeSortie: i.id }))}
                          >
                            <span className={s.issueTitre}>
                              <span className={s.issueIcone}>
                                <i.icone aria-hidden="true" />
                              </span>
                              <strong>{i.titre}</strong>
                            </span>
                            <small>{i.detail}</small>
                            {actif && (
                              <span className={s.coche}>
                                <FaCheck />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Fiche terminée : détails de l'issue choisie */}
                    {lecture && !editionIssue && fiche.suite && <SuiteDonnee suite={fiche.suite} consultationId={Number(id)} />}

                    {/* Issue « Sortie » : possibilité de joindre des documents facultatifs */}
                    {v.modeSortie === 'sortie' && !lecture && <PiecesAJoindre facultatif pieces={pieces} onChange={setPieces} />}

                    {v.modeSortie === 'teleconsultation' && (!lecture || editionIssue) && (
                      <>
                        <IssueTelemedecine valeur={tele} onChange={setTele} />
                        <PiecesAJoindre facultatif pieces={pieces} onChange={setPieces} />
                      </>
                    )}

                    {/* Référence du patient (interne / externe), infirmier·ère comme médecin */}
                    {v.modeSortie === 'envoi-medecin' && (!lecture || editionIssue) && (
                      <IssueReference valeur={referenceSaisie} onChange={setReferenceSaisie} envoiDirect={infirmier && !editionIssue} />
                    )}

                    {v.modeSortie === 'urgence' && !lecture && (
                      <div className={s.hospBloc}>
                        {/* Service appelé : au choix, ou tous les services */}
                        <div className={s.champ}>
                          <span>
                            Service appelé <small className={s.facultatif}>(facultatif)</small>
                          </span>
                          <SelectRecherche
                            id="urgence-service"
                            options={(servicesUrgence ?? []).map((x) => ({ id: x.id, name: x.libelle, detail: `${x.hopitaux} établissement${x.hopitaux > 1 ? 's' : ''}` }))}
                            value={urgenceService}
                            onChange={setUrgenceService}
                            optionVide="Tous les services"
                            placeholder={servicesUrgence ? 'Tous les services' : 'Chargement…'}
                            placeholderRecherche="Rechercher un service…"
                            aucunResultat="Aucun service ne correspond"
                          />
                        </div>
                        <p className={s.alerteUrgence}>
                          <FaPhoneVolume aria-hidden="true" />
                          <span>
                            {urgenceService
                              ? `L’appel vidéo sonne chez les médecins du service ${servicesUrgence?.find((x) => x.id === urgenceService)?.libelle ?? 'choisi'} dans le réseau des hôpitaux utilisant GEMMA : le premier qui décroche prend le patient.`
                              : 'L’appel vidéo sonne chez les médecins de tous les services dans le réseau des hôpitaux utilisant GEMMA : le premier qui décroche prend le patient.'}
                          </span>
                        </p>
                      </div>
                    )}

                    {v.modeSortie === 'hospitalisation' && !lecture && <IssueHospitalisation valeur={hosp.diagnostic || !v.diagnostic ? hosp : { ...hosp, diagnostic: v.diagnostic }} onChange={setHosp} />}

                    {/* Télé-expertise : en interne (médecin de l'hôpital) ou en externe (autre établissement), documents partagés */}
                    {expertise && (!lecture || editionIssue) && (
                      <>
                        {/* Télé-expertise (interne / externe) et type de demande (urgente / programmée) sur la même ligne */}
                        <div className={s.ligneChoixDouble}>
                        <div className={s.ligneChoix}>
                          <span className={s.sousTitre}>
                            Télé-expertise <em className={s.requis}>*</em>
                          </span>
                          <Choix
                            nom="Télé-expertise en interne ou en externe"
                            valeur={v.modeSortie === 'refere-interne' ? 'En interne' : v.modeSortie === 'refere-externe' ? 'En externe' : null}
                            options={['En interne', 'En externe']}
                            onChange={(x) => setV((y) => ({ ...y, modeSortie: x === 'En interne' ? 'refere-interne' : x === 'En externe' ? 'refere-externe' : 'teleexpertise' }))}
                          />
                        </div>
                        {/* Délai de réponse (tableaux cliniques de télémédecine) : urgente < 30 min, programmée 24 à 48 h */}
                        <div className={s.ligneChoix}>
                          <span className={s.sousTitre}>
                            Type de demande <em className={s.requis}>*</em>
                          </span>
                          <Choix
                            nom="Type de télé-expertise"
                            valeur={momentReference.urgente === true ? URGENTE : momentReference.urgente === false ? PROGRAMMEE : null}
                            options={[URGENTE, PROGRAMMEE]}
                            onChange={(x) => setMomentReference((m) => ({ ...m, urgente: x === URGENTE ? true : x === PROGRAMMEE ? false : null }))}
                          />
                        </div>
                        </div>
                        <p className={s.note}>
                          {v.modeSortie === 'refere-interne'
                            ? 'En interne : un médecin de l’hôpital donne son avis à partir des documents partagés.'
                            : v.modeSortie === 'refere-externe'
                              ? 'En externe : un médecin d’un autre établissement, dans le réseau des hôpitaux utilisant GEMMA, donne son avis à partir des documents partagés.'
                              : 'Précisez si l’avis est demandé en interne (médecin de l’hôpital) ou en externe (autre établissement).'}
                        </p>
                        {v.modeSortie !== 'teleexpertise' && (
                          <>
                            {v.modeSortie === 'refere-interne' ? (
                              <ChoixMedecinReference
                                serviceId={serviceInterne}
                                onService={setServiceInterne}
                                valeur={medecinReference}
                                onChange={setMedecinReference}
                                moment={momentReference}
                                onMoment={setMomentReference}
                                documents={<PiecesAJoindre compact facultatif pieces={pieces} onChange={setPieces} />}
                              />
                            ) : (
                              <ChoixServiceExterne
                                valeur={serviceExterne}
                                onChange={setServiceExterne}
                                hopital={hopitalExterne}
                                onHopital={setHopitalExterne}
                                medecin={medecinExterne}
                                onMedecin={setMedecinExterne}
                                horsDistrict={expertiseHorsDistrict}
                                onHorsDistrict={setExpertiseHorsDistrict}
                                moment={momentReference}
                                onMoment={setMomentReference}
                                documents={<PiecesAJoindre compact facultatif pieces={pieces} onChange={setPieces} />}
                              />
                            )}
                          </>
                        )}
                      </>
                    )}

                    <label className={s.champ}>
                      <span>Justification / résumé de l’issue {justificationRequise && <em>*</em>}</span>
                      <textarea
                        rows={3}
                        placeholder={
                          v.modeSortie === 'hospitalisation' ? 'Motif de l’hospitalisation, consignes…' : v.modeSortie === 'sortie' ? 'Conseils donnés au patient (facultatif)…' : 'Précisez le motif et la destination…'
                        }
                        {...champ('justification')}
                      />
                    </label>

                    <dl className={s.recap}>
                      {resume.map((r) => (
                        <div key={r.libelle}>
                          <dt>{r.libelle}</dt>
                          <dd>{r.valeur}</dd>
                        </div>
                      ))}
                    </dl>

                    {editionIssue && (
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
                        <button type="button" className={c.secondaire} onClick={annulerEditionIssue} disabled={envoi}>
                          <FaTimes aria-hidden="true" /> Annuler
                        </button>
                        <button type="button" className={c.principal} onClick={() => void validerModificationIssue()} disabled={envoi}>
                          <FaPaperPlane aria-hidden="true" /> {envoi ? 'Transfert en cours…' : 'Confirmer le transfert'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Télé-expertise reçue : résultat au requérant (médecin ou infirmier·ère demandeur) */}
                {etapeResultat && etape === E_RESULTAT && (
                  <div className={s.etapeResultat}>
                      <motion.div className={s.champsResultat} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                        <label className={s.champ}>
                          <span>Consignes au requérant</span>
                          <textarea
                            rows={4}
                            maxLength={10000}
                            value={consignesResultat}
                            onChange={(e) => setConsignesResultat(e.target.value)}
                            placeholder="Ce que le requérant doit faire : traitement à donner, examens à demander, surveillance, orientation, quand recontacter…"
                          />
                        </label>
                        <label className={s.champ}>
                          <span>
                            Avis / conclusion <small className={s.facultatif}>(facultatif)</small>
                          </span>
                          <textarea rows={4} maxLength={10000} value={avisResultat} onChange={(e) => setAvisResultat(e.target.value)} placeholder="Votre avis d’expert sur le cas présenté…" />
                        </label>
                        <PiecesAJoindre pieces={piecesResultat} onChange={setPiecesResultat} facultatif />
                      </motion.div>
                    <p className={s.note}>En terminant la consultation, la réponse est envoyée au requérant : il la retrouve dans « Réponses d’expertise ».</p>
                  </div>
                )}
              </motion.section>
            </AnimatePresence>
          </fieldset>

          {/* --- Navigation --- */}
          <footer className={s.navigation}>
            <button type="button" className={c.secondaire} onClick={() => allerA(etape - 1)} disabled={etape === 0}>
              <FaArrowLeft aria-hidden="true" /> Précédent
            </button>
            <span className={s.progression}>
              Étape {etape + 1} sur {etapes.length}
            </span>
            {etape < etapes.length - 1 ? (
              <button type="button" className={c.principal} onClick={() => void allerA(etape + 1)} disabled={sauvegardeEtape}>
                {sauvegardeEtape ? 'Enregistrement…' : 'Suivant'} <FaArrowRight aria-hidden="true" />
              </button>
            ) : lecture ? (
              fiche.peutModifierIssue && !editionIssue ? (
                <button type="button" className={c.principal} onClick={ouvrirEditionIssue}>
                  <FaShareSquare aria-hidden="true" /> Modifier l’issue / Transférer
                </button>
              ) : editionIssue ? (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className={c.secondaire} onClick={annulerEditionIssue} disabled={envoi}>
                    <FaTimes aria-hidden="true" /> Annuler
                  </button>
                  <button type="button" className={c.principal} onClick={() => void validerModificationIssue()} disabled={envoi}>
                    <FaPaperPlane aria-hidden="true" /> {envoi ? 'Transfert…' : 'Confirmer le transfert'}
                  </button>
                </div>
              ) : (
                <button type="button" className={c.secondaire} onClick={() => navigate(-1)}>
                  Retour
                </button>
              )
            ) : (
              <button type="button" className={c.principal} onClick={demanderFin} disabled={envoi}>
                {v.modeSortie === 'envoi-medecin' ? <FaPaperPlane aria-hidden="true" /> : <FaSave aria-hidden="true" />}{' '}
                {envoi
                  ? 'Enregistrement…'
                  : v.modeSortie === 'envoi-medecin'
                    ? infirmier && referenceEnvoiDirect(referenceSaisie)
                      ? 'Envoyer au médecin'
                      : 'Référer le patient'
                    : 'Terminer la consultation'}
              </button>
            )}
          </footer>
        </div>

        {/* ================= FICHE PATIENT ================= */}
        <aside className={`${c.bloc} ${s.fiche}`} aria-label="Fiche du patient">
          <div className={s.ficheHaut}>
            <AvatarPatient patient={patient} />
            <div>
              <strong>{patient.nom}</strong>
              <small>
                {feminin ? 'Féminin' : patient.genre ? 'Masculin' : '—'} · {age(patient.dateNaissance) ?? 'Âge inconnu'}
              </small>
              <code>{patient.code}</code>
            </div>
          </div>
          {consultation.urgence && <span className={`${c.badge} ${s.badgeUrgence}`}>Urgence</span>}

          <dl className={s.ficheInfos}>
            <div>
              <dt>Prestation</dt>
              <dd>{consultation.prestation}</dd>
            </div>
            <div>
              <dt>Arrivée</dt>
              <dd>
                {jour(consultation.date)} à {heure(consultation.date)}
              </dd>
            </div>
            <div>
              <dt>Groupe sanguin</dt>
              <dd>{patient.groupeSanguin ?? '—'}</dd>
            </div>
            <div>
              <dt>Allergies</dt>
              <dd className={patient.allergies ? s.alerteTexte : ''}>{patient.allergies ?? 'Aucune connue'}</dd>
            </div>
            <div>
              <dt>Téléphone</dt>
              <dd>{patient.telephone ?? '—'}</dd>
            </div>
          </dl>

          {(consultation.infirmier || consultation.observationInfirmiere) && (
            <div className={s.noteInfirmier}>
              <span>
                <FaHeartbeat aria-hidden="true" /> Prise en charge infirmière
              </span>
              {consultation.infirmier && <small>par {consultation.infirmier}</small>}
              {consultation.observationInfirmiere && <p>{consultation.observationInfirmiere}</p>}
            </div>
          )}

          <div className={s.antecedentsVisites}>
            <span className={s.sousTitre}>
              <FaRedo aria-hidden="true" /> Consultations précédentes
            </span>
            {fiche.historique.length === 0 ? (
              <p className={s.note}>Première consultation du patient.</p>
            ) : (
              <ul>
                {fiche.historique.map((h) => (
                  <li key={h.id}>
                    <small>{jour(h.date)}</small>
                    <strong>{h.motif}</strong>
                    {h.diagnostic && <span>{h.diagnostic}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Consultation terminée : suite donnée (à qui, quand, état) */}
          {/* Télé-expertise reçue : la saisie de la consultation du demandeur est reprise, modifiable */}
          {fiche.expertiseRecue && (
            <div className={s.noteInfirmier}>
              <span>
                <FaUserMd aria-hidden="true" /> Télé-expertise demandée{fiche.repriseExpertise?.par ? ` par ${fiche.repriseExpertise.par}` : ''}
              </span>
              {!lecture && fiche.repriseExpertise && (
                <p>Ce qu’il a renseigné lors de sa consultation (anamnèse, constantes, examen, diagnostic, prescriptions…) est repris dans le formulaire : vous pouvez tout modifier.</p>
              )}
              <Link to={`${infirmier ? '/infirmier' : '/medecin'}/referes/${fiche.expertiseRecue.origineId}/resume`} className={s.lienResultat}>
                <FaFilePdf aria-hidden="true" /> Voir le résumé (PDF)
              </Link>
            </div>
          )}

          {/* Patient référé par l'infirmier·ère : sa saisie est reprise, et sa fiche de référence est consultable */}
          {fiche.repriseReference && (
            <div className={s.noteInfirmier}>
              <span>
                <FaShareSquare aria-hidden="true" /> Patient référé{fiche.repriseReference.par ? ` par ${fiche.repriseReference.par}` : ''}
              </span>
              {!lecture && fiche.repriseReference.saisieReprise && (
                <p>Ce que l’infirmier·ère a renseigné (anamnèse, constantes, examen, diagnostic, prescriptions…) est repris dans le formulaire : vous pouvez tout modifier.</p>
              )}
              <Link to={`${infirmier ? '/infirmier' : '/medecin'}/consultations/reference/${fiche.repriseReference.referenceId}`} className={s.lienResultat}>
                <FaFileDownload aria-hidden="true" /> Voir la fiche de référence
              </Link>
            </div>
          )}

          {/* Consultation commencée par l'infirmier·ère puis envoyée au médecin */}
          {!lecture && fiche.envoiMedecin && (
            <div className={s.noteInfirmier}>
              <span>
                <FaUserMd aria-hidden="true" /> Envoyée par {fiche.envoiMedecin.par ?? 'l’infirmier·ère'}
              </span>
              <p>Sa saisie (anamnèse, examen, prescriptions…) est reprise dans le formulaire : complétez puis terminez la consultation.</p>
            </div>
          )}
          {lecture && fiche.suite && <SuiteDonnee suite={fiche.suite} consultationId={Number(id)} />}


          {/* Images et documents joints par le requérant (télé-expertise, téléconsultation, référence) */}
          {(fiche.documentsRequerant?.length ?? 0) > 0 && (
            <DocumentsRequerant consultationId={fiche.consultation.id} documents={fiche.documentsRequerant!} />
          )}

          {/* Documents joints à la consultation (sortie, téléconsultation ou référence interne / externe) */}
          {lecture &&
            (fiche.valeurs.modeSortie === 'sortie' ||
              fiche.valeurs.modeSortie === 'refere-interne' ||
              fiche.valeurs.modeSortie === 'refere-externe' ||
              fiche.valeurs.modeSortie === 'teleconsultation' ||
              fiche.valeurs.modeSortie === 'envoi-medecin') && (
              <DocumentsReference
                consultationId={fiche.consultation.id}
                documents={references}
                onChange={setReferences}
                onVerifierAvantAction={fiche.compteService ? executerAvecVerification : undefined}
              />
            )}

          {/* Documents à télécharger (consultation terminée) */}
          {lecture && (
            <div className={s.documentsFiche}>
              <span className={s.sousTitre}>
                <FaFileDownload aria-hidden="true" /> Documents
              </span>
              {!fiche.valeurs.medicaments.length && !fiche.valeurs.examens.length && !fiche.valeurs.arret ? (
                <p className={s.note}>Aucun document prescrit lors de cette consultation.</p>
              ) : (
                DOCUMENTS_IMPRIMABLES.filter((d) => (d.id === 'ordonnance' ? fiche.valeurs.medicaments.length : d.id === 'examens' ? fiche.valeurs.examens.length : fiche.valeurs.arret)).map((d) => (
                  <Link key={d.id} to={`${racine}/${fiche.consultation.id}/document/${d.id}`} className={s.documentLien}>
                    <d.icone aria-hidden="true" />
                    <span>{d.titre}</span>
                    <FaDownload aria-hidden="true" />
                  </Link>
                ))
              )}
            </div>
          )}

          {issueActive && etape === E_ISSUE && (
            <p className={s.ficheIssue}>
              <FaUserMd aria-hidden="true" /> Issue : <strong>{issueActive.titre}</strong>
            </p>
          )}
        </aside>
      </div>

      {/* « Consulter » puis sortie sans issue : annuler la consultation, la garder, ou rester */}
      <FenetreQuitter
        ouvert={!!garde.sortie}
        enCours={annulation}
        aBrouillon={brouillonSauvegarde}
        onRester={garde.fermer}
        onGarder={() => {
          const s2 = garde.sortie;
          garde.liberer();
          garde.fermer();
          if (s2) quitter(s2, navigate);
        }}
        onAnnulerConsultation={async () => {
          const s2 = garde.sortie;
          if (!fiche || !s2) return;
          setAnnulation(true);
          try {
            await api.annuler(fiche.consultation.id);
            alerte.succes('Consultation annulée : le patient est comme avant.');
            garde.liberer();
            garde.fermer();
            quitter(s2, navigate);
          } catch (e) {
            alerte.echec(`Annulation impossible : ${messageErreur(e)}`);
          } finally {
            setAnnulation(false);
          }
        }}
      />

      {/* Infirmier·ère : choix du médecin (service + créneau) ; la consultation passe chez lui, non terminée */}
      <EnvoiMedecin
        ouvert={choixMedecin}
        enCours={envoi}
        serviceId={fiche?.consultation.serviceId ?? null}
        service={fiche?.consultation.service ?? null}
        onFermer={() => setChoixMedecin(false)}
        onEnvoyer={async (doctorId) => {
          if (!fiche) return;
          setEnvoi(true);
          try {
            const { modeSortie: _issue, justification: _j, ...saisie } = v;
            const r = await api.envoyerMedecin(fiche.consultation.id, doctorId, { ...saisie, imc: imcCalcule });
            garde.liberer();
            alerte.succes(r.message);
            setChoixMedecin(false);
            navigate('/infirmier');
          } catch (e) {
            alerte.echec(`Envoi impossible : ${messageErreur(e)}`);
          } finally {
            setEnvoi(false);
          }
        }}
      />

      <ConfirmDialog
        ouvert={confirmation}
        titre="Terminer la consultation ?"
        message={`Issue : ${issueActive?.titre ?? v.modeSortie}.${
          etapeResultat ? ' La réponse (avis, consignes, documents) sera envoyée au requérant.' : ''
        } La consultation ne pourra plus être modifiée ensuite.`}
        confirmer="Terminer"
        enCours={envoi}
        onConfirmer={terminer}
        onAnnuler={() => setConfirmation(false)}
      />

      <VerificationPersonnel
        ouvert={!!verifEnAttente}
        titre={verifEnAttente?.titre}
        onVerifier={(identite) => api.verifierPersonnel(fiche.consultation.id, identite)}
        onValide={(identite) => {
          const suite = verifEnAttente?.suite;
          setVerifEnAttente(null);
          void suite?.(identite);
        }}
        onFermer={() => setVerifEnAttente(null)}
      />
    </div>
  );
}
