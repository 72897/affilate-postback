import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { api, backendUrl, messageOf, postbackBase, type Click, type Named, type Overview, type Stats } from '../lib/api';

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const money = (amount: number, currency: string) => `${amount.toLocaleString('en', { maximumFractionDigits: 2 })} ${currency}`;
const time = (value: string) => new Date(value).toLocaleString();

export default function Dashboard() {
	const router = useRouter();
	const affiliateId = Number(router.query.affiliate_id);
	const [data, setData] = useState<{ overview: Overview; stats: Stats; campaigns: Named[] } | null>(null);
	const [error, setError] = useState('');
	const [filter, setFilter] = useState('');
	const [campaignId, setCampaignId] = useState('');
	const [clickId, setClickId] = useState('');

	const load = useCallback(async () => {
		if (!affiliateId) return;
		try {
			const [overview, stats, campaigns] = await Promise.all([
				api<Overview>(`/affiliates/${affiliateId}/overview`),
				api<Stats>(`/affiliates/${affiliateId}/stats`),
				api<Named[]>('/campaigns')
			]);
			setData({ overview, stats, campaigns });
			setError('');
		} catch (e) {
			setError(messageOf(e));
		}
	}, [affiliateId]);

	useEffect(() => {
		load();
	}, [load]);

	async function logClick(event: FormEvent) {
		event.preventDefault();
		try {
			await api(`/click?${new URLSearchParams({ affiliate_id: String(affiliateId), campaign_id: campaignId, click_id: clickId })}`);
			setClickId('');
			await load();
		} catch (e) {
			setError(messageOf(e));
		}
	}

	if (router.isReady && !affiliateId) {
		return (
			<main>
				<p>No affiliate selected. <Link href="/">Choose one</Link></p>
			</main>
		);
	}
	if (!data) return <main>{error ? <p role="alert">{error} <Link href="/">Back</Link></p> : <p>Loading...</p>}</main>;

	const { overview, stats, campaigns } = data;
	const keep = (row: { campaign_id: number }) => !filter || row.campaign_id === Number(filter);
	const clicks = overview.clicks.filter(keep);
	const conversions = overview.conversions.filter(keep);
	const trackingLink = `${backendUrl}/click?affiliate_id=${affiliateId}&campaign_id=${campaignId || '{campaign_id}'}&click_id={click_id}`;
	const postbackLink = `${postbackBase}/postback?affiliate_id=${affiliateId}&click_id={click_id}&amount={amount}&currency={currency}&transaction_id={transaction_id}`;

	return (
		<main>
			<Link href="/">← All affiliates</Link>
			<h1>{overview.affiliate.name}</h1>
			{error && <p role="alert">{error}</p>}

			<div className="grid cards">
				<Card label="Clicks" value={String(stats.clicks)} />
				<Card label="Conversions" value={String(stats.conversions)} />
				<Card label="Conversion rate" value={percent(stats.conversion_rate)} />
				<Card label="Revenue" value={stats.revenue.map((r) => money(r.amount, r.currency)).join(' + ') || '0'} />
			</div>

			<section>
				<h2>Last 30 days</h2>
				<Chart daily={stats.daily} />
			</section>

			<div className="grid">
				<section>
					<h2>Links</h2>
					<label>
						Campaign
						<select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
							<option value="">Select campaign</option>
							{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
						</select>
					</label>
					<CopyLink label="Tracking link" value={trackingLink} />
					<CopyLink label="Postback URL for the advertiser" value={postbackLink} />
					<form onSubmit={logClick} className="row">
						<input placeholder="click_id (e.g. abc123)" aria-label="Click ID" value={clickId} onChange={(e) => setClickId(e.target.value)} required />
						<button disabled={!campaignId}>Log test click</button>
					</form>
				</section>
				<section>
					<h2>By campaign</h2>
					<Table
						head={['Campaign', 'Clicks', 'Conversions', 'Rate']}
						rows={stats.campaigns.map((c) => [c.name, c.clicks, c.conversions, percent(c.converted_clicks / c.clicks)])}
						keys={stats.campaigns.map((c) => c.id)}
					/>
				</section>
			</div>

			<label className="filter">
				Show
				<select value={filter} onChange={(e) => setFilter(e.target.value)}>
					<option value="">All campaigns</option>
					{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
				</select>
			</label>
			<section>
				<h2>Clicks ({clicks.length})</h2>
				<Table
					head={['Campaign', 'Click ID', 'Time', 'Simulate postback']}
					rows={clicks.map((c) => [c.campaign_name, c.click_id, time(c.created_at), <PostbackSimulator key="p" affiliateId={affiliateId} click={c} onDone={load} />])}
					keys={clicks.map((c) => c.id)}
				/>
			</section>
			<section>
				<h2>Conversions ({conversions.length})</h2>
				<Table
					head={['Campaign', 'Click ID', 'Amount', 'Transaction', 'Time']}
					rows={conversions.map((v) => [v.campaign_name, v.click_id, money(v.amount, v.currency), v.transaction_id || '-', time(v.created_at)])}
					keys={conversions.map((v) => v.id)}
				/>
			</section>
		</main>
	);
}

function Card({ label, value }: { label: string; value: string }) {
	return (
		<section>
			<small>{label}</small>
			<strong>{value}</strong>
		</section>
	);
}

function Table({ head, rows, keys }: { head: string[]; rows: React.ReactNode[][]; keys: number[] }) {
	if (!rows.length) return <p className="muted">Nothing here yet.</p>;
	return (
		<div className="scroll">
			<table>
				<thead>
					<tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
				</thead>
				<tbody>
					{rows.map((row, i) => <tr key={keys[i]}>{row.map((cell, j) => <td key={head[j]}>{cell}</td>)}</tr>)}
				</tbody>
			</table>
		</div>
	);
}

function Chart({ daily }: { daily: Stats['daily'] }) {
	const max = Math.max(1, ...daily.map((d) => Math.max(d.clicks, d.conversions)));
	return (
		<>
			<div className="chart" role="img" aria-label="Clicks and conversions per day">
				{daily.map((d) => (
					<div key={d.day} title={`${d.day}: ${d.clicks} clicks, ${d.conversions} conversions`}>
						<span className="clicks" style={{ height: `${(d.clicks / max) * 100}%` }} />
						<span className="conversions" style={{ height: `${(d.conversions / max) * 100}%` }} />
					</div>
				))}
			</div>
			<p className="legend">
				<span className="clicks" /> Clicks <span className="conversions" /> Conversions, busiest day {max}
			</p>
		</>
	);
}

function CopyLink({ label, value }: { label: string; value: string }) {
	const [copied, setCopied] = useState(false);
	async function copy() {
		try {
			await navigator.clipboard.writeText(value);
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		} catch {
			window.prompt('Copy this link', value);
		}
	}
	return (
		<div className="link">
			<small>{label}</small>
			<code>{value}</code>
			<button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
		</div>
	);
}

function PostbackSimulator({ affiliateId, click, onDone }: { affiliateId: number; click: Click; onDone: () => Promise<void> }) {
	const [amount, setAmount] = useState('100');
	const [currency, setCurrency] = useState('USD');
	const [status, setStatus] = useState('');

	async function submit(event: FormEvent) {
		event.preventDefault();
		setStatus('Sending...');
		try {
			await api(`/postback?${new URLSearchParams({ affiliate_id: String(affiliateId), click_id: click.click_id, amount, currency })}`);
			await onDone();
			setStatus('');
		} catch (e) {
			setStatus(messageOf(e));
		}
	}

	return (
		<form onSubmit={submit} className="row">
			<input size={6} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={`Amount for ${click.click_id}`} inputMode="decimal" required />
			<input size={4} value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label={`Currency for ${click.click_id}`} maxLength={3} required />
			<button disabled={status === 'Sending...'}>Postback</button>
			{status && <small role="status">{status}</small>}
		</form>
	);
}
