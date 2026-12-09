import type { CurrentUser } from '../auth/permissions';
import { notFound } from '../errors';
import { findPeriod, listPeriods } from '../repositories/periods';
import { listCampaigns, listDonationTypes, listOrgans } from '../repositories/reference';
import { can, forbidden, scopedOrganIdFor } from './access-scope';

/** Data pilihan untuk filter dan form: periode, organ, campaign, jenis donasi. */
export async function getReferenceData(db: D1Database, user: CurrentUser, periodCode?: string | null) {
  if (!can(user, 'dashboard:read')) throw forbidden();
  const period = await findPeriod(db, periodCode);
  if (!period) throw notFound('Periode');

  const organScope = scopedOrganIdFor(user);
  const [periods, organs, campaigns, donationTypes] = await Promise.all([
    listPeriods(db),
    listOrgans(db),
    listCampaigns(db, period.id),
    listDonationTypes(db),
  ]);
  return {
    period,
    periods,
    organs: organScope ? organs.filter(organ => organ.id === organScope) : organs,
    campaigns: organScope ? campaigns.filter(campaign => campaign.organId === organScope) : campaigns,
    donationTypes,
  };
}
