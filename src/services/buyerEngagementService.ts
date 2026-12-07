
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface RevealPhoneResponse {
  available: boolean;
  carId: string;
  dealerId?: string;
  dealerName: string;
  phoneDisplay?: string;
  e164?: string;
  telHref?: string;
  reason?: string;
}

export interface WhatsAppContactResponse {
  available: boolean;
  carId: string;
  dealerId?: string;
  dealerName: string;
  whatsappUrl?: string;
  prefilledMessage?: string;
  reason?: string;
}

export interface NegotiationMessageItem {
  id: string;
  sender: 'buyer' | 'ai' | 'dealer' | 'system';
  text: string;
  offerAmount?: number | null;
  createdAt: string;
}

export type NegotiationStatus =
  | 'active'
  | 'offer_pending'
  | 'countered'
  | 'accepted'
  | 'rejected'
  | 'closed';

export interface BuyerNegotiationSession {
  id: string;
  carId: string;
  carTitle: string;
  carSlug: string;
  dealerId: string;
  inquiryId: string | null;
  buyerName: string;
  buyerEmail: string;
  askingPrice: number;
  latestOfferAmount: number | null;
  dealerCounterAmount: number | null;
  agreedPrice: number | null;
  status: NegotiationStatus;
  dealerDecisionNote: string | null;
  messages: NegotiationMessageItem[];
  updatedAt: string;
  createdAt: string;
}

export interface StartNegotiationResult {
  sessionSecret: string;
  negotiation: BuyerNegotiationSession;
}

export interface DealerNegotiationRecord {
  id: string;
  car_id: string;
  car_title: string;
  car_slug: string;
  car_status: string;
  dealer_id: string;
  dealer_name?: string;
  dealer_location?: string;
  inquiry_id: string | null;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  asking_price: number;
  minimum_price: number | null;
  latest_offer_amount: number | null;
  dealer_counter_amount: number | null;
  agreed_price: number | null;
  status: NegotiationStatus;
  ai_summary: string | null;
  dealer_decision_note: string | null;
  decided_at: string | null;
  messages_json: NegotiationMessageItem[];
  created_at: string;
  updated_at: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (!isSupabaseConfigured) return headers;

  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Public caller without session
  }

  return headers;
}

function getClientSessionHeader(): Record<string, string> {
  if (typeof window === 'undefined') return {};

  try {
    const key = 'manifold_buyer_session_id';
    let id = window.sessionStorage.getItem(key);

    if (!id) {
      id = `${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;

      window.sessionStorage.setItem(key, id);
    }

    return { 'x-manifold-session': id };
  } catch {
    return {};
  }
}

export class BuyerEngagementApiError extends Error {
  status: number;
  code?: string;
  isSold?: boolean;

  constructor(
    message: string,
    status: number,
    code?: string,
    isSold?: boolean
  ) {
    super(message);
    this.name = 'BuyerEngagementApiError';
    this.status = status;
    this.code = code;
    this.isSold = isSold;
  }
}

async function parseErrorResponse(
  res: Response,
  fallbackMsg: string
): Promise<BuyerEngagementApiError> {
  const body = await res.json().catch(() => null);

  if (
    res.status === 503 &&
    body?.code === 'RATE_LIMIT_STORE_UNAVAILABLE'
  ) {
    return new BuyerEngagementApiError(
      'Service is temporarily verifying request safety. Please try again in a moment.',
      res.status,
      body.code
    );
  }

  if (res.status === 429) {
    return new BuyerEngagementApiError(
      body?.error ||
        'Too many requests in a short time. Please wait a moment and try again.',
      res.status,
      body?.code
    );
  }

  return new BuyerEngagementApiError(
    body?.error || fallbackMsg,
    res.status,
    body?.code,
    Boolean(
      body?.isSold ||
        (res.status === 409 && body?.code === 'VEHICLE_SOLD')
    )
  );
}

export const buyerEngagementService = {
  // ==========================================
  // REVEAL DEALER PHONE NUMBER
  // Uses the Supabase reveal_vehicle_phone RPC
  // ==========================================

  async revealDealerPhone(
    carId: string,
    dealerName: string
  ): Promise<RevealPhoneResponse> {
    if (!isSupabaseConfigured) {
      throw new BuyerEngagementApiError(
        'Database connection is unavailable.',
        503
      );
    }

    if (!carId) {
      throw new BuyerEngagementApiError(
        'Vehicle ID is missing.',
        400
      );
    }

    const { data, error } = await supabase.rpc(
      'reveal_vehicle_phone',
      {
        p_car_id: carId,
      }
    );

    if (error) {
      console.error('Vehicle phone reveal RPC error:', error);

      throw new BuyerEngagementApiError(
        error.message || 'Unable to reveal dealer phone number.',
        500,
        error.code
      );
    }

    if (!data?.success) {
      return {
        available: false,
        carId,
        dealerName,
        reason:
          data?.message ||
          'Dealer phone number is unavailable.',
      };
    }

    const phone = String(data.phone || '').trim();

    if (!phone) {
      return {
        available: false,
        carId,
        dealerName,
        reason: 'Dealer phone number is unavailable.',
      };
    }

    return {
      available: true,
      carId,
      dealerName: data.vehicle ? dealerName : dealerName,
      phoneDisplay: phone,
      telHref: `tel:${phone}`,
    };
  },

  // ==========================================
  // WHATSAPP CONTACT
  // Existing backend implementation preserved
  // ==========================================

  async requestDealerWhatsApp(
    slugOrId: string,
    listingUrl?: string
  ): Promise<WhatsAppContactResponse> {
    const headers = {
      ...(await getAuthHeaders()),
      ...getClientSessionHeader(),
    };

    const res = await fetch(
      `/api/cars/${encodeURIComponent(slugOrId)}/whatsapp-contact`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ listingUrl }),
      }
    );

    if (!res.ok) {
      throw await parseErrorResponse(
        res,
        'Unable to open dealer WhatsApp chat.'
      );
    }

    return res.json();
  },

  // ==========================================
  // START AI VEHICLE NEGOTIATION
  // ==========================================

  async startVehicleNegotiation(input: {
    carIdOrSlug: string;
    buyerName: string;
    buyerEmail: string;
    buyerPhone?: string;
    initialOffer?: number | null;
    message?: string;
  }): Promise<StartNegotiationResult> {
    const headers = {
      ...(await getAuthHeaders()),
      ...getClientSessionHeader(),
    };

    const res = await fetch('/api/negotiations/start', {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });

    if (!res.ok) {
      throw await parseErrorResponse(
        res,
        'Unable to start AI bargaining session.'
      );
    }

    return res.json();
  },

  // ==========================================
  // SEND NEGOTIATION MESSAGE
  // ==========================================

  async sendNegotiationMessage(
    negotiationId: string,
    input: {
      sessionSecret: string;
      message?: string;
      offerAmount?: number | null;
    }
  ): Promise<{
    negotiation: BuyerNegotiationSession;
    reply: string;
  }> {
    const headers = {
      ...(await getAuthHeaders()),
      ...getClientSessionHeader(),
    };

    const res = await fetch(
      `/api/negotiations/${encodeURIComponent(negotiationId)}/message`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      }
    );

    if (!res.ok) {
      throw await parseErrorResponse(res, 'Unable to send offer.');
    }

    return res.json();
  },

  // ==========================================
  // GET DEALER NEGOTIATIONS
  // ==========================================

  async getDealerNegotiations(): Promise<
    DealerNegotiationRecord[]
  > {
    const headers = await getAuthHeaders();

    if (!headers.Authorization) return [];

    const res = await fetch('/api/dealer/negotiations', {
      headers,
      cache: 'no-store',
    });

    if (!res.ok) return [];

    const payload = await res.json().catch(() => ({}));

    return Array.isArray(payload?.negotiations)
      ? payload.negotiations
      : [];
  },

  // ==========================================
  // DEALER NEGOTIATION DECISION
  // ==========================================

  async decideDealerNegotiation(
    negotiationId: string,
    input: {
      action: 'accept' | 'reject' | 'counter';
      counterAmount?: number;
      note?: string;
    }
  ): Promise<DealerNegotiationRecord> {
    const headers = await getAuthHeaders();

    const res = await fetch(
      `/api/dealer/negotiations/${encodeURIComponent(
        negotiationId
      )}/decision`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify(input),
      }
    );

    if (!res.ok) {
      throw await parseErrorResponse(
        res,
        'Unable to record dealer decision.'
      );
    }

    const payload = await res.json();

    return payload.negotiation;
  },

  // ==========================================
  // GET ADMIN NEGOTIATIONS
  // ==========================================

  async getAdminNegotiations(): Promise<
    DealerNegotiationRecord[]
  > {
    const headers = await getAuthHeaders();

    if (!headers.Authorization) return [];

    const res = await fetch('/api/admin/negotiations', {
      headers,
      cache: 'no-store',
    });

    if (!res.ok) return [];

    const payload = await res.json().catch(() => ({}));

    return Array.isArray(payload?.negotiations)
      ? payload.negotiations
      : [];
  },
};
