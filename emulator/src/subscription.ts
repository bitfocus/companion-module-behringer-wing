import { samePeer, type Peer } from './transport.ts'

/** How long a holder keeps the Subscription without renewing it. */
export const SUBSCRIPTION_LIFETIME_MS = 10_000

/** The console's single Subscription slot. */
export interface Subscription {
	/** The current holder, if any. */
	readonly holder: Peer | undefined
	/** Milliseconds since the epoch when the holder last took or renewed the slot. */
	readonly renewedAt: number | undefined
	/** Gives the slot to `peer` for a fresh lifetime, taking it from any other holder. */
	take(peer: Peer): void
	is(peer: Peer): boolean
	/** Empties the slot without notice to the holder and clears its expiry timer. */
	drop(): void
}

export const SUBSCRIBE_ADDRESSES: ReadonlySet<string> = new Set(['/*S', '/*s', '/*b'])

export function createSubscription(lifetime = SUBSCRIPTION_LIFETIME_MS): Subscription {
	let holder: Peer | undefined
	let expiry: ReturnType<typeof setTimeout> | undefined
	let renewedAt: number | undefined

	const drop = (): void => {
		clearTimeout(expiry)
		expiry = undefined
		holder = undefined
		renewedAt = undefined
	}

	return {
		get holder() {
			return holder
		},
		get renewedAt() {
			return renewedAt
		},
		take: (peer) => {
			clearTimeout(expiry)
			holder = { address: peer.address, port: peer.port }
			renewedAt = Date.now()
			expiry = setTimeout(drop, lifetime)
		},
		is: (peer) => holder !== undefined && samePeer(holder, peer),
		drop,
	}
}
