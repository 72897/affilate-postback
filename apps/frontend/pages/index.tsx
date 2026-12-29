import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, create, messageOf, type Named } from '../lib/api';

export default function Home() {
	const [affiliates, setAffiliates] = useState<Named[]>([]);
	const [campaigns, setCampaigns] = useState<Named[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');

	const load = useCallback(async () => {
		try {
			const [people, offers] = await Promise.all([api<Named[]>('/affiliates'), api<Named[]>('/campaigns')]);
			setAffiliates(people);
			setCampaigns(offers);
			setError('');
		} catch (e) {
			setError(messageOf(e));
		}
		setLoading(false);
	}, []);

	useEffect(() => {
		load();
	}, [load]);

	return (
		<main>
			<h1>Affiliate Tracker</h1>
			<p className="muted">Pick an affiliate to see clicks, conversions and revenue.</p>
			{error && (
				<p role="alert">
					{error} <button onClick={load}>Try again</button>
				</p>
			)}
			{loading && <p>Loading...</p>}
			<div className="grid">
				<section>
					<h2>Affiliates</h2>
					<ul>
						{affiliates.map((a) => (
							<li key={a.id}>
								<Link href={`/dashboard?affiliate_id=${a.id}`}>{a.name}</Link> <small>ID {a.id}</small>
							</li>
						))}
					</ul>
					<AddForm label="New affiliate" table="affiliates" onAdded={load} />
				</section>
				<section>
					<h2>Campaigns</h2>
					<ul>
						{campaigns.map((c) => (
							<li key={c.id}>
								{c.name} <small>ID {c.id}</small>
							</li>
						))}
					</ul>
					<AddForm label="New campaign" table="campaigns" onAdded={load} />
				</section>
			</div>
		</main>
	);
}

function AddForm({ label, table, onAdded }: { label: string; table: 'affiliates' | 'campaigns'; onAdded: () => void }) {
	const [name, setName] = useState('');
	const [error, setError] = useState('');

	async function submit(event: FormEvent) {
		event.preventDefault();
		try {
			await create(table, name);
			setName('');
			setError('');
			onAdded();
		} catch (e) {
			setError(messageOf(e));
		}
	}

	return (
		<form onSubmit={submit} className="row">
			<input value={name} onChange={(e) => setName(e.target.value)} placeholder={label} aria-label={label} required maxLength={100} />
			<button>Add</button>
			{error && <p role="alert">{error}</p>}
		</form>
	);
}
