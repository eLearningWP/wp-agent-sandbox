import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { packageBinary } from '../package-bin.js';
import { findAvailablePort } from '../port.js';
import { runProcess } from '../process.js';
import { ensureStateDirectory, readState, removeState, writeState } from '../state.js';

function wpEnvEnvironment( context ) {
	return {
		WP_ENV_HOME: path.join( context.paths.root, 'wp-env-home' ),
		WP_ENV_PORT: String( context.port ),
	};
}

function generatedConfigPath( context ) {
	return path.join( context.paths.root, 'wp-env.json' );
}

const VERSION_CHECK_URL = 'https://api.wordpress.org/core/version-check/1.7/';
const RELEASE_VERSION = /^\d+\.\d+(\.\d+)?(-(alpha|beta|rc)\d*)?$/i;
const PRUNE_MARKER = 'WP_AGENT_SANDBOX_PRUNE:';

/**
 * Resolves "latest" to the newest stable WordPress release number using the
 * WordPress.org version-check API. Pinned versions pass through unchanged.
 */
export async function resolveWordPressVersion( version, fetchImpl = fetch ) {
	if ( version && 'latest' !== version ) {
		return version;
	}
	let response;
	try {
		response = await fetchImpl( VERSION_CHECK_URL, { signal: AbortSignal.timeout( 30000 ) } );
	} catch ( error ) {
		throw new Error( `Could not resolve the latest WordPress version: ${ error.message }` );
	}
	if ( ! response.ok ) {
		throw new Error( `Could not resolve the latest WordPress version: HTTP ${ response.status }.` );
	}
	const latest = ( await response.json() ).offers?.[ 0 ]?.version;
	if ( ! latest || ! RELEASE_VERSION.test( latest ) ) {
		throw new Error( 'Could not resolve the latest WordPress version from WordPress.org.' );
	}
	return latest;
}

/**
 * Maps a resolved WordPress version to wp-env's `core` source. Release numbers
 * use the official WordPress.org release package, which ships only the recent
 * default themes; any other value (a branch such as "6.8-branch") falls back
 * to the matching WordPress/WordPress Git ref.
 */
export function wpEnvCore( version ) {
	if ( RELEASE_VERSION.test( version ) ) {
		return `https://downloads.wordpress.org/release/wordpress-${ version }.zip`;
	}
	return `WordPress/WordPress#${ version }`;
}

/**
 * Directory name wp-env gives a theme source: the last path segment without
 * `.zip`, a Git ref, or a trailing version number.
 */
export function themeSourceSlug( source ) {
	const segment = source.split( '#' )[ 0 ].split( '?' )[ 0 ].replace( /\/+$/, '' ).split( '/' ).pop() ?? '';
	return segment.replace( /\.zip$/i, '' ).replace( /\.git$/i, '' ).replace( /\.(\d+\.)*\d+$/, '' );
}

/**
 * PHP run through `wp eval` after start. It lists the themes bundled with core
 * other than the WordPress default (WP_DEFAULT_THEME), the active theme, and
 * themes the manifest installs explicitly.
 */
export function bundledThemePruneScript( keep ) {
	return [
		`$keep = array_merge( json_decode( '${ JSON.stringify( keep ).replace( /[\\']/g, '\\$&' ) }', true ), array( WP_DEFAULT_THEME, get_stylesheet(), get_template() ) );`,
		"$bundled = new ReflectionProperty( 'WP_Theme', 'default_themes' );",
		'if ( PHP_VERSION_ID < 80100 ) {',
		'	$bundled->setAccessible( true );',
		'}',
		'$remove = array();',
		'foreach ( array_keys( $bundled->getValue() ) as $slug ) {',
		'	if ( ! in_array( $slug, $keep, true ) && wp_get_theme( $slug )->exists() ) {',
		'		$remove[] = $slug;',
		'	}',
		'}',
		`echo '${ PRUNE_MARKER }' . wp_json_encode( $remove ) . "\\n";`,
	].join( '\n' );
}

export function parsePruneOutput( stdout ) {
	const line = stdout.split( '\n' ).find( ( candidate ) => candidate.startsWith( PRUNE_MARKER ) );
	if ( ! line ) {
		throw new Error( `Could not read the bundled theme list from WP-CLI: ${ stdout }` );
	}
	return JSON.parse( line.slice( PRUNE_MARKER.length ) );
}

/**
 * Keeps only the current default theme from the core package, so a sandbox
 * does not carry every previous Twenty* theme. Themes are files in the
 * sandbox's own core copy; the database is untouched.
 */
async function pruneBundledThemes( context ) {
	const keep = ( context.config.wordpress.themes ?? [] ).map( themeSourceSlug );
	const result = await runWpEnv( context, [ 'run', 'cli', 'wp', 'eval', bundledThemePruneScript( keep ) ] );
	const remove = parsePruneOutput( result.stdout );
	if ( remove.length > 0 ) {
		await runWpEnv( context, [ 'run', 'cli', 'wp', 'theme', 'delete', ...remove ] );
	}
}

async function writeGeneratedConfig( context ) {
	const config = {
		core: wpEnvCore( await resolveWordPressVersion( context.config.wordpress.version ) ),
		phpVersion: context.config.wordpress.phpVersion,
		multisite: Boolean( context.config.wordpress.multisite ),
		plugins: context.config.wordpress.plugins ?? [],
		themes: context.config.wordpress.themes ?? [],
		config: context.config.wordpress.config ?? {},
		port: context.port,
		autoPort: true,
		testsEnvironment: false,
		mappings: {
			[ `wp-content/plugins/${ context.config.project.slug }` ]: context.projectRoot,
		},
	};

	await ensureStateDirectory( context.paths );
	await writeFile( generatedConfigPath( context ), `${ JSON.stringify( config, null, 2 ) }\n`, 'utf8' );
}

async function runWpEnv( context, args, options = {} ) {
	const binary = packageBinary( '@wordpress/env', 'wp-env' );
	return runProcess(
		process.execPath,
		[ binary, `--config=${ generatedConfigPath( context ) }`, ...args ],
		{
			cwd: context.projectRoot,
			env: wpEnvEnvironment( context ),
			...options,
		}
	);
}

async function runProfileCommands( context, commands ) {
	for ( const command of commands ) {
		await runWpEnv( context, [ 'run', 'cli', 'wp', ...command ], { inherit: true } );
	}
}

export function normalizeStatus( context, wpEnvStatus ) {
	const url = wpEnvStatus.urls?.development ?? `http://127.0.0.1:${ context.port }`;
	return {
		id: context.id,
		provider: 'wp-env',
		profile: context.profileName,
		status: wpEnvStatus.status ?? 'running',
		worktree: context.projectRoot,
		url,
		adminUrl: `${ url.replace( /\/$/, '' ) }/wp-admin/`,
		credentials: {
			username: 'admin',
			password: 'password',
		},
		subsites: ( context.profile.subsites ?? [] ).map( ( subsite ) => `${ url.replace( /\/$/, '' ) }/${ subsite.replace( /^\//, '' ) }` ),
		stateDirectory: context.paths.root,
		wpEnv: wpEnvStatus,
	};
}

async function statusFromWpEnv( context, options = {} ) {
	const result = await runWpEnv( context, [ 'status', '--json' ], { allowFailure: true } );
	if ( 0 !== result.exitCode ) {
		const stored = await readState( context.paths );
		return stored ? { ...stored, status: 'stopped' } : null;
	}

	let parsed;
	try {
		parsed = JSON.parse( result.stdout );
	} catch {
		throw new Error( `wp-env returned invalid JSON status: ${ result.stdout || result.stderr }` );
	}
	const status = normalizeStatus( context, parsed );
	if ( options.useStoredProfile ) {
		const stored = await readState( context.paths );
		if ( stored?.profile ) {
			status.profile = stored.profile;
		}
	}
	return status;
}

export const wpEnvProvider = {
	async up( context ) {
		const existing = await this.status( context );
		if ( existing && 'running' === existing.status ) {
			if ( existing.profile !== context.profileName ) {
				throw new Error( `Sandbox is already running with profile "${ existing.profile }"; use reset or destroy before selecting "${ context.profileName }".` );
			}
			return existing;
		}
		context.port = await findAvailablePort( context.port );
		await writeGeneratedConfig( context );
		await runWpEnv( context, [ 'start', '--auto-port' ], { stream: true } );
		await pruneBundledThemes( context );
		await runProfileCommands( context, context.profile.wpEnv?.seed ?? [] );
		const status = await statusFromWpEnv( context );
		await writeState( context.paths, status );
		return status;
	},

	async status( context ) {
		if ( ! await readState( context.paths ) ) {
			return null;
		}
		return statusFromWpEnv( context, { useStoredProfile: true } );
	},

	async wp( context, args ) {
		if ( 0 === args.length ) {
			throw new Error( 'wp requires WP-CLI arguments after --.' );
		}
		await runWpEnv( context, [ 'run', 'cli', 'wp', ...args ], { inherit: true } );
	},

	async verify( context ) {
		await runProfileCommands( context, context.profile.wpEnv?.verify ?? [] );
	},

	async logs( context ) {
		await runWpEnv( context, [ 'logs' ], { inherit: true, allowFailure: true } );
	},

	async stop( context ) {
		await runWpEnv( context, [ 'stop' ], { inherit: true, allowFailure: true } );
		const stored = await readState( context.paths );
		if ( stored ) {
			await writeState( context.paths, { ...stored, status: 'stopped' } );
		}
	},

	async reset( context ) {
		await runWpEnv( context, [ 'reset', 'all' ], { inherit: true } );
		await runProfileCommands( context, context.profile.wpEnv?.seed ?? [] );
		const status = await statusFromWpEnv( context );
		await writeState( context.paths, status );
		return status;
	},

	async destroy( context ) {
		await runWpEnv( context, [ 'destroy', '--force' ], { inherit: true, allowFailure: true } );
		await removeState( context.paths );
	},
};
