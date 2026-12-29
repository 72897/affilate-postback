export const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000';
export const postbackBase = process.env.NEXT_PUBLIC_POSTBACK_BASE || 'http://localhost:4000';

export type Named = { id: number; name: string };
export type Click = { id: number; campaign_id: number; campaign_name: string; click_id: string; created_at: string };
export type Conversion = Click & { amount: number; currency: string; transaction_id: string | null };
export type Overview = { affiliate: Named; clicks: Click[]; conversions: Conversion[] };
export type Stats = {
	clicks: number;
	conversions: number;
	conversion_rate: number;
	revenue: Array<{ currency: string; amount: number }>;
	campaigns: Array<Named & { clicks: number; conversions: number; converted_clicks: number }>;
	daily: Array<{ day: string; clicks: number; conversions: number }>;
};

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
	const response = await fetch(`${backendUrl}${path}`, options);
	const body = await response.json().catch(() => ({}));
	if (!response.ok) throw new Error(body.error || body.message || `Request failed (${response.status})`);
	return body;
}

export const create = (table: 'affiliates' | 'campaigns', name: string) =>
	api<Named>(`/${table}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name })
	});

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong');
