import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';

export interface IdentitePersonnelSaisie {
  matricule?: string | null;
  contact?: string | null;
  nomPrenoms?: string | null;
}

const normCode = (v: unknown) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
const normTel = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const normNom = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bdr\.?\s+/gi, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Lit les en-têtes X-Personnel-* envoyés après validation du pop-up de vérification */
export function identiteDepuisRequete(req: Request): IdentitePersonnelSaisie {
  const lire = (cle: string) => {
    const brut = req.headers[cle];
    const val = Array.isArray(brut) ? brut[0] : brut;
    if (!val) return '';
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  };
  return {
    matricule: lire('x-personnel-matricule'),
    contact: lire('x-personnel-contact'),
    nomPrenoms: lire('x-personnel-nom'),
  };
}

/**
 * Vérifie que la personne qui souhaite modifier ou ajouter sur un compte de service
 * est bien le personnel qui a réalisé la consultation :
 *   - les 3 champs (matricule, contact, nom et prénoms) doivent être renseignés ;
 *   - au moins 2 informations sur 3 doivent correspondre exactement aux données enregistrées.
 */
export async function verifierIdentiteConsultant(
  db: DataSource,
  consultationId: number,
  saisie?: IdentitePersonnelSaisie,
): Promise<void> {
  const matSaisi = normCode(saisie?.matricule);
  const telSaisi = normTel(saisie?.contact);
  const nomSaisi = normNom(saisie?.nomPrenoms);

  if (!matSaisi || !telSaisi || !nomSaisi) {
    throw new BadRequestException('Veuillez renseigner votre matricule, votre contact et votre nom et prénoms.');
  }

  // 1. Personnel consultant enregistré lors d'une consultation sur compte de service
  const [pers] = await db.query(
    'SELECT matricule, contact, nom_prenoms FROM fm_consultations_personnel WHERE consultation_id = ? LIMIT 1',
    [consultationId],
  );

  let refMatricule = '';
  let refContact = '';
  let refNom = '';

  if (pers) {
    refMatricule = normCode(pers.matricule);
    refContact = normTel(pers.contact);
    refNom = normNom(pers.nom_prenoms);
  } else {
    // 2. Repli : consultation effectuée par un compte nominatif
    const [auteur] = await db.query(
      `SELECT COALESCE(d.matricule, i.matricule) AS matricule,
              COALESCE(d.contact, i.contact) AS contact,
              CONCAT_WS(' ', COALESCE(du.name, iu.name), COALESCE(du.prenom, iu.prenom)) AS nom_prenoms
         FROM consultations c
         LEFT JOIN doctors d ON d.id = c.doctor_id
         LEFT JOIN users du ON du.id = d.user_id
         LEFT JOIN infirmiers i ON i.id = c.infirmier_id AND c.doctor_id IS NULL
         LEFT JOIN users iu ON iu.id = i.user_id
        WHERE c.id = ? LIMIT 1`,
      [consultationId],
    );
    if (!auteur || String(auteur.matricule ?? '').startsWith('SRV')) {
      throw new ForbiddenException(
        "Impossible de vérifier l'identité : aucun personnel consultant n'est enregistré pour cette consultation.",
      );
    }
    refMatricule = normCode(auteur.matricule);
    refContact = normTel(auteur.contact);
    refNom = normNom(auteur.nom_prenoms);
  }

  let correspondances = 0;
  if (refMatricule && matSaisi === refMatricule) correspondances++;
  if (refContact && telSaisi === refContact) correspondances++;
  if (refNom && nomSaisi === refNom) correspondances++;

  if (correspondances < 2) {
    throw new ForbiddenException(
      'Accès refusé : vos informations ne correspondent pas au personnel qui a fait cette consultation (au moins 2 informations sur 3 doivent être correctes).',
    );
  }
}
