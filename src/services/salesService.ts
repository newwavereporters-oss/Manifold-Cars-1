import { supabase, checkIsSupabaseConfigured } from '../lib/supabase';

export interface SaleRecord {
  id: string;
  car_id: string;
  car_title?: string;
  dealer_id?: string;
  buyer_name: string;
  buyer_phone?: string;
  buyer_email?: string;
  sale_price: number;
  status: 'pending' | 'completed' | 'cancelled';
  sale_date: string;
  created_at: string;
}

export interface CommissionRecord {
  id: string;
  sale_id: string;
  dealer_id?: string;
  commission_type: 'percentage' | 'fixed';
  commission_rate: number;
  commission_amount: number;
  currency: string;
  status: 'pending' | 'paid' | 'cancelled';
  paid_at?: string;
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

class SalesService {
  public async getSales(): Promise<SaleRecord[]> {
    const headers = await getBearerHeaders();
    if (headers.Authorization) {
      const res = await fetch('/api/sales', { headers });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload?.error || `Failed to load sales (${res.status}).`);
      }
      return Array.isArray(payload?.sales) ? payload.sales : [];
    }

    if (!checkIsSupabaseConfigured()) {
      throw new Error('Supabase is not configured.');
    }

    const { data, error } = await supabase
      .from('sales')
      .select('id, car_id, dealer_id, buyer_name, buyer_phone, buyer_email, sale_price, status, sale_date, created_at, cars (title), dealers (name)')
      .order('sale_date', { ascending: false });

    if (error) {
      throw new Error(`Failed to load sales: ${error.message}`);
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      car_id: row.car_id,
      car_title: row.cars?.title || 'Sold Vehicle',
      dealer_id: row.dealer_id,
      buyer_name: row.buyer_name,
      buyer_phone: row.buyer_phone,
      buyer_email: row.buyer_email,
      sale_price: Number(row.sale_price) || 0,
      status: row.status || 'completed',
      sale_date: row.sale_date || new Date().toISOString(),
      created_at: row.created_at || new Date().toISOString(),
    }));
  }

  public async getCommissions(): Promise<CommissionRecord[]> {
    const headers = await getBearerHeaders();
    if (headers.Authorization) {
      const res = await fetch('/api/sales/commissions', { headers });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload?.error || `Failed to load commissions (${res.status}).`);
      }
      return Array.isArray(payload?.commissions) ? payload.commissions : [];
    }

    if (!checkIsSupabaseConfigured()) {
      throw new Error('Supabase is not configured.');
    }

    const { data, error } = await supabase
      .from('commissions')
      .select('id, sale_id, dealer_id, commission_type, commission_rate, commission_amount, currency, status, paid_at, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to load commissions: ${error.message}`);
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      sale_id: row.sale_id,
      dealer_id: row.dealer_id,
      commission_type: row.commission_type || 'percentage',
      commission_rate: Number(row.commission_rate ?? 0),
      commission_amount: Number(row.commission_amount ?? 0),
      currency: row.currency || 'NGN',
      status: row.status || 'pending',
      paid_at: row.paid_at,
      created_at: row.created_at || new Date().toISOString(),
    }));
  }

  public async createSale(sale: Partial<SaleRecord>): Promise<SaleRecord> {
    const headers = await getBearerHeaders(true);
    if (!headers.Authorization) {
      throw new Error('Administrator authentication session is required to record a sale.');
    }

    const res = await fetch('/api/sales', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: sale.id,
        car_id: sale.car_id,
        buyer_name: sale.buyer_name || 'MANIFOLD Buyer',
        buyer_phone: sale.buyer_phone || '',
        buyer_email: sale.buyer_email || '',
        sale_price: Number(sale.sale_price) || 0,
        status: sale.status || 'completed',
      }),
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || `Failed to record sale (${res.status}).`);
    }

    return payload.sale as SaleRecord;
  }
}

export const salesService = new SalesService();
