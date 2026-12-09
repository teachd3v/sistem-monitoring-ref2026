// Tebakan awal tag transaksi saat upload. Validator tetap memeriksa dan bisa mengubahnya.
import { dayOfWeek, type LocalDateTime } from './statement';

export interface TaggableCampaign {
  id: string;
  name: string;
  organId: string;
  defaultDonationType: string;
  uniqueCode: string | null;
}

export interface AutoTag {
  campaignId: string | null;
  programOrganId: string | null;
  donationTypeCode: string | null;
  uniqueCode: string | null;
  category: 'uang' | 'barang';
  method: 'transfer' | 'tunai';
  donorType: 'individu';
  /** Aturan yang dipakai, ditampilkan ke validator sebagai alasan tebakan. */
  rule: 'kode_unik' | 'organ' | 'subuh' | 'jumat' | 'zakat' | 'default' | 'tidak_ada';
}

/** Organ pusat: donasinya memakai campaign umum, bukan campaign "<Organ> ...". */
export const CENTRAL_ORGAN_CODE = 'HOLDING';

export function autoTag(input: {
  amount: number;
  rawDescription: string;
  transactedAt: LocalDateTime;
  sourceOrgan: { id: string; code: string };
  campaigns: TaggableCampaign[];
}): AutoTag {
  const text = input.rawDescription.toLowerCase();
  const base = {
    category: text.includes('barang') ? 'barang' : 'uang',
    method: text.includes('tunai') ? 'tunai' : 'transfer',
    donorType: 'individu',
  } as const;
  const byName = new Map(input.campaigns.map(campaign => [campaign.name.toLowerCase(), campaign]));
  const tagWith = (campaign: TaggableCampaign | undefined, rule: AutoTag['rule'], uniqueCode: string | null = null): AutoTag | null =>
    campaign
      ? {
          ...base,
          campaignId: campaign.id,
          programOrganId: campaign.organId,
          donationTypeCode: campaign.defaultDonationType,
          uniqueCode,
          rule,
        }
      : null;

  // 1. Dua digit terakhir nominal = kode unik campaign.
  const code = String(input.amount % 100).padStart(2, '0');
  const byCode = input.campaigns.find(campaign => campaign.uniqueCode === code);
  const tagged = tagWith(byCode, 'kode_unik', byCode ? code : null);
  if (tagged) return tagged;

  // 2. Organ selain pusat: campaign milik organ itu menurut kata kunci.
  const organ = input.sourceOrgan.code;
  if (organ !== CENTRAL_ORGAN_CODE) {
    const name = text.includes('zakat')
      ? `Zakat ${organ}`
      : text.includes('wakaf')
        ? `Wakaf ${organ}`
        : text.includes('infak') || text.includes('sedekah')
          ? `Infak ${organ}`
          : `${organ} Berbagi`;
    const byOrgan = tagWith(byName.get(name.toLowerCase()), 'organ');
    if (byOrgan) return byOrgan;
  }

  // 3. Campaign umum berdasarkan waktu dan kata kunci.
  const { hour } = input.transactedAt;
  const fallbacks: [boolean, string, AutoTag['rule']][] = [
    [hour >= 3 && hour < 6, 'Sedekah Subuh dan Sedekah 1 Miliar', 'subuh'],
    [dayOfWeek(input.transactedAt) === 5 && hour >= 6, 'Sedekah Jumat', 'jumat'],
    [text.includes('zakat'), 'Zakat Ramadan', 'zakat'],
    [true, 'Sedekah Ramadan', 'default'],
  ];
  for (const [applies, name, rule] of fallbacks) {
    const result = applies ? tagWith(byName.get(name.toLowerCase()), rule) : null;
    if (result) return result;
  }

  return {
    ...base,
    campaignId: null,
    programOrganId: input.sourceOrgan.id,
    donationTypeCode: null,
    uniqueCode: null,
    rule: 'tidak_ada',
  };
}
