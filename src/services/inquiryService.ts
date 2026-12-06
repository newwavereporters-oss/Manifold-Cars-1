import { BuyerInquiry } from '../types';
import { supabase } from '../lib/supabase';

export type InquiryDetailedStatus =
  | 'new'
  | 'contacted'
  | 'qualified'
  | 'viewing_scheduled'
  | 'negotiating'
  | 'won'
  | 'lost'
  | 'closed';

export interface InquiryRecord extends BuyerInquiry {
  id: string;
  status: any;
  created_at: string;
}

async function getBearerHeaders(includeJson = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // ignore
  }
  return headers;
}

class InquiryService {
  public async getInquiries(): Promise<InquiryRecord[]> {
    const headers = await getBearerHeaders();
    if (!headers.Authorization) {
      throw new Error('Administrator authentication session is required to load buyer enquiries.');
    }

    const res = await fetch('/api/inquiries', { headers });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || `Failed to load buyer inquiries (${res.status}).`);
    }

    return Array.isArray(payload?.inquiries) ? payload.inquiries : [];
  }

  public async createInquiry(inquiry: Partial<BuyerInquiry>): Promise<InquiryRecord> {
    const headers = await getBearerHeaders(true);
    const res = await fetch('/api/inquiries', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        car_id: inquiry.car_id || null,
        full_name: inquiry.full_name,
        phone_number: inquiry.phone_number,
        email: inquiry.email?.trim() || '',
        location: inquiry.location || 'Lagos',
        preferred_contact: inquiry.preferred_contact || 'whatsapp',
        needs_financing: Boolean(inquiry.needs_financing),
        needs_inspection: Boolean(inquiry.needs_inspection),
        notes: inquiry.notes || '',
      }),
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || `Failed to submit enquiry (${res.status}).`);
    }

    return payload.inquiry as InquiryRecord;
  }

  public async updateInquiryStatus(id: string, status: InquiryDetailedStatus): Promise<void> {
    const headers = await getBearerHeaders(true);
    if (!headers.Authorization) {
      throw new Error('Administrator authentication session is required.');
    }

    const res = await fetch(`/api/inquiries/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status }),
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || `Failed to update inquiry status (${res.status}).`);
    }
  }
}

export const inquiryService = new InquiryService();
