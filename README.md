# ReelFiles

Compare media files and manage Real-Debrid transfers from your desktop. Check audio and subtitles, then watch, download or cast to Stremio.

## Start

Double-click **ReelFiles**. The desktop app includes its own runtime and opens in a dedicated window. Opening it again brings the same session forward.

On macOS, open **ReelFiles.app** from Applications or search for ReelFiles in Spotlight. The red close button and ⌘W hide the window while the local server continues running. Click the Dock icon to return. Press ⌘Q to quit ReelFiles and stop the local server.

On Windows x64, copy **ReelFiles-Portable-x64.exe** anywhere and double-click it. No installation, Node.js or administrator access is required. Allow a few seconds for the app to unpack into your temporary folder. Closing the window stops the local server, then the launcher removes the temporary app files. If you enable **Remember connections**, the settings stay in `%USERPROFILE%\.reelfiles\settings.json` on that computer. Copying the executable alone leaves them behind.

For folder builds on Windows or Linux, keep the whole packaged folder together. Closing the window quits the app.

The desktop app and browser server use the same local port. Only the desktop app can open OS-encrypted connections. If you already started the browser version with `npm start`, press Ctrl+C in that terminal before opening the desktop app.

## Update the desktop app

Keep **ReelFiles.app** or the portable Windows executable in a folder you can write to. Extract the Mac ZIP before starting ReelFiles. The updater is available on Apple silicon and portable Windows x64.

ReelFiles checks [GitHub Releases](https://github.com/bigBrainZeit/ReelFiles/releases) for a newer stable build when the desktop app starts. No account or token is required. A dot on the down arrow beside **Real-Debrid** means an update is available. Open the arrow for **App updates**.

- Turn off **Check for updates on startup** to check manually. **Check for updates** works at any time. Drafts and prereleases are skipped.
- **Dismiss update** clears the current offer. The next check can offer it again.
- **Install and restart** asks for confirmation before downloading anything. Finish local playback and downloads first. Unsaved connections end at restart. ReelFiles verifies GitHub's asset size and SHA-256 digest and checks the package identity and version before replacing the app. It waits for the current process or portable launcher to exit. The previous version stays in a hidden folder next to the app until the new interface loads and confirms startup. If the new process exits before confirmation, the helper restores and reopens the previous version. If Windows cannot confirm that a stalled launcher has exited, the backup remains in the adjacent `.reelfiles-update-*` folder for manual recovery.

If an update fails, check folder permissions and free space. You can also quit and replace the app manually from [ReelFiles releases](https://github.com/bigBrainZeit/ReelFiles/releases). Your saved settings, favorites and inspections are stored separately.

## Connect and browse

Home starts with an empty search. Click **ReelFiles** to return there, or use **Browse** to return to your current comparison. Cinemeta supplies title and episode details without an account. When you select a movie or episode, ReelFiles requests files from your enabled sources while it fetches title details.

1. In **Sources → Quick Add**, select **Indexers** and search by name or description. Use **Show all** to expand the selection. You can connect Torrentio, Comet and MediaFusion independently. Public Domain Movies, Magnetar and TorrentClaw also provide catalogs. Some results overlap across providers. ReelFiles keeps your Real-Debrid key separate. For a [custom Torrentio configuration](https://torrentio.strem.fun/configure) or another Stremio add-on, paste the HTTPS or `stremio://` manifest link under **Custom connection → Direct add-on**. The **AIOStreams** tab accepts your aggregator profile separately. Its upstream filters apply only to that connection.
2. Optionally select **Prowlarr** and provide its base URL and API key. Movies and series include Prowlarr results from a text search, which can include loosely related titles. Select **All files** for a general query across enabled Prowlarr indexers. Usenet entries are browse-only.
3. For Real-Debrid paste the [personal API token](https://real-debrid.com/apitoken) in **Sources**. Keep the token and manifest URLs private. Use trusted providers and media you have permission to access.
4. Choose **Browse**. Search by title, IMDb ID or IMDb title URL and press Enter. Choose the title and, for series, a season and episode. Results appear as each provider responds. Duplicate releases stay separate. Use the title bar on a file to see its complete filename, metadata and available actions.

## Browse catalogs

1. Open **Catalogs → Add catalog**, then search for a provider and click **Add**. Choose **Browse** on its card or return to **Catalogs**. You can explore lists before connecting an indexer.
2. Select a provider and a list. Try **Streaming Catalogs** for a platform, **Film Festivals** for an award or **Star Wars Universe** for a timeline. Where offered, **Filter list** shows the provider’s genres, years, languages or other choices. **Load more** keeps the selected filter.
3. Pick a movie to compare files. For a series, choose the season and episode first. File searches go to enabled indexers that support the title type. A catalog listing does not establish regional availability, audio or embedded subtitles.

Quick Add uses the [community Marvel catalog](https://github.com/Kellogs12/marvel-dc-stremio) and the [May 2025 Star Wars Universe lists](https://github.com/tapframe/addon-star-wars/tree/e0adead883c76f57211d17b283c5b02cdf8c4747). If you connected either suspended service, remove that source and add it again through Quick Add.

When Rotten Tomatoes returns an empty movie list, ReelFiles tries its first genre and shows the selection in **Catalog filter**. Criterion Collection offers **Load more** after a full page of 100 titles.

ReelFiles accepts IMDb-linked movies and series, including supported mixed lists. For a TMDB ID it first asks the catalog for an IMDb match if the catalog supports metadata. Connected TMDB and TheTVDB providers can resolve their own IDs when a card has no IMDb link. Only the selected card needs a lookup. If there is no IMDb match, try searching by name. Lists that require a text search, private history or another unsupported parameter stay hidden. If a provider changes its lists or filters, reconnect the add-on with its manifest link.

Filter by **Source** to isolate a connection or **Indexer** to isolate a provider reported by an add-on or Prowlarr. Public indexers normally return torrent references. Add a result to Real-Debrid and select a file before inspecting, playing, casting or downloading it.

The app keeps credentials in the local process by default. **Remember connections** encrypts saved connections with OS storage in the desktop app. The browser server warns before saving unencrypted connections. When you open the desktop app, it encrypts readable browser settings in place. The browser server cannot open the encrypted file. Uncheck Remember to remove a readable saved copy. If settings are unreadable or an add-on lacks saved media types, ReelFiles leaves the file untouched and allows temporary connections. To start over, quit the app and move `~/.reelfiles/settings.json` to a secure backup location. Search results are session-only. Results expire after four hours. Provider links can expire sooner.

## Title and episode metadata

Open **Sources → Metadata** to choose a language and fallback order. Optionally enter a [TMDB API key or Read Access Token](https://www.themoviedb.org/settings/api) or a [TheTVDB API key](https://thetvdb.com/api-information) with a subscriber PIN if required. **Save metadata settings** verifies new credentials before applying your changes. Leave connected fields blank to keep them. Use the disconnect controls to remove them. These preferences and keys follow **Remember connections**.

ReelFiles sends the search term or ID to the first configured provider, trying the next on an error or missing match. Cinemeta uses its own language. Artwork can load from MetaHub, TMDB and TheTVDB. Search also accepts IDs such as `tmdb:438631` and `tvdb:81189` with the corresponding service connected and the right movie or series type. File lookups and casting still use IMDb IDs. **All files** searches go straight to Prowlarr.

Open **Title details** for the synopsis, rating, credits, alternate titles, IDs and a trailer where available. Series include season navigation, specials, thumbnails, episode descriptions and air dates. You can enter season and episode numbers manually. The local **Title and episode cache** stores up to 1,000 selected records for 24 hours in `~/.reelfiles/titles.sqlite`, separated by provider and language. This database can reveal titles you opened even with history off. Use **Clear metadata cache** to remove cached details. It leaves favorites, history, file inspections and open comparisons intact.

### File matching

**Matched** means the filename agrees with a known title and year or episode number. **Possible match** includes partial titles, incomplete details and season packs. **Mismatch** flags conflicting evidence such as another remake, sequel or episode. **Unknown** means there is too little evidence. Open **File details** to see why. These labels never remove results automatically.

Use **Release filters** for confidence, filename title, year, season, episode, release date and bitrate. **Include missing metadata** keeps rows lacking a filtered value. Release dates come from matched movies or episodes. The edition filter uses release tags. When a file has a size and duration, ReelFiles can estimate its bitrate. It can also use a matched movie or episode runtime. Estimates are labeled and measured values take priority. Title matches do not establish which audio or subtitle tracks are embedded.

This product uses the TMDB API but is not endorsed or certified by TMDB. [TMDB logo by Travis Bell](https://commons.wikimedia.org/wiki/File:Tmdb.new.logo.svg), unchanged, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Additional data provided by [TheTVDB](https://thetvdb.com/).

## Quality sorting

Search results start with **Quality ↓**. Higher resolution comes first. Within a resolution, the order is Remux, BluRay, WEB-DL, WEBRip, HDTV and DVD, then unrecognized formats. Higher bitrate breaks ties. Unknown resolutions appear last. The order updates as providers respond and inspections refine the measurements. Select **Source order** to return to the original result order.

## Automatic file details

ReelFiles applies add-on reports and matching file lists to every result as sources respond. Results stay separate. A torrent hash can identify a cache report for the whole torrent. Sharing tracks requires the same torrent and file index, or the same filename and exact byte count when both entries lack an index. Conflicting sizes or ambiguous file lists leave the match unconfirmed. Subtitle counts above the table cover all returned rows, including filtered ones.

Turn on **Auto-inspect playable files** above the table to inspect direct links one at a time, including hidden rows, late arrivals and files with reported tracks. The switch is off by default. Once confirmed, it stays on for future searches on this device until you turn it off. Inspection reads up to 16 MiB per file and can trigger provider transfers. An exact duplicate can reuse a successful inspection. A failed check leaves existing reports intact and the row available for manual retry. **Stop after this file** also turns off future automatic scans. Leaving Browse pauses the queue after the current file. A new search replaces the queue.

Successful inspections are saved automatically on this computer, independently of **Remember connections**. A matching result uses the saved tracks before automatic inspection starts, even after you quit and reopen ReelFiles. File details show the saved date. Choose **Reinspect tracks** to refresh a file or **Sources → Saved file inspections → Clear saved inspections** to clear the store for future searches. The current results stay visible.

The local database at `~/.reelfiles/inspections.sqlite` holds up to 10,000 measurements, their dates and hashed file identifiers. The cache uses the torrent and file index or the unindexed filename and exact byte count described above. When those are unavailable, it can use a video hash with an exact size or an exact stream link with its file and title context. Link-based matches expire after seven days and changing links may require another inspection. The database does not store raw stream URLs, credentials, video files, search responses or Real-Debrid availability. Failed inspections are never saved.

Search does not add torrents, start Real-Debrid live tests, fetch Prowlarr torrent files or contact iTorrents. A magnet alone has no playable media to inspect. Use an existing playable link or open a ready file in your library.

## Navigate and compare

Use the arrows beside the logo, mouse navigation buttons, **Alt+Left / Right** or **⌘[ / ⌘]**. After selecting a movie or episode, Back returns to the title matches or the loaded catalog. Select **Change episode** to stay with the series. **Browse** returns to the current comparison and the ReelFiles logo returns home. Navigation retains up to 50 views in the current window.

Returning to a comparison keeps the sort order, filters and checked files. Refresh repeats the search and retains checked files where a unique source, hash, file index and name still match. An active filter stays visible even if inspection changes the last matching file. Use **Reset filters** to see all files.

**Sources → Test connection** checks an individual manifest or Prowlarr server. The timestamp is the last connection test in this session. A successful response does not guarantee every title is available. You can retry one failed source in the results, or retry a failed catalog page without losing the titles already loaded.

## Find embedded subtitles

Under **Filters → Embedded subtitles**, choose a language found in the results. If there are more than three, use the dropdown to see them all. The table shows your selected subtitle and audio languages first and highlights them on matching files.

Leave **Include unknowns** checked to keep files with missing track information visible. Use **Inspect unknowns** to check visible playable files one at a time, or use the scan button on a single file. Newly detected languages appear in the filters.

Turn off **Include unknowns** to see only matches. **Exclude forced-only** hides files where the selected language has only forced subtitles. **Inspected files only** limits results to files ReelFiles has checked directly. A checkmark indicates inspection and an asterisk marks forced-only languages.

ReelFiles uses MediaInfo to read up to 16 MiB per file through HTTP byte ranges. Inspection requires a direct playable link or a ready Real-Debrid file. Opening a provider URL can trigger a transfer or generate a link on that service. Unsupported range requests and unlabelled tracks can leave the language unknown. File tags can be wrong. The app does not analyze speech or subtitle text. External subtitles, audio and filename language hints do not qualify as embedded subtitles.

**Sources → Show more track data from AIOStreams** provides optional lines for the [custom description formatter](https://aiostreams.org/reference/custom-formatter/). Append them on separate lines in a dedicated profile. This exposes known embedded languages, track flags, audio and the torrent hash where available. The formatter also includes the debrid service, its reported cache status, video and audio formats, bitrate and duration. If you already use the formatter, replace the previous lines with the updated set. Track information from a formatter or add-on is shown as reported until inspection. Resolution, codec, edition and size may initially be inferred from release text.

**File details** uses the add-on’s filename, size, torrent file index and structured release data where present. Inspecting a playable file can reveal its exact dimensions, container, bitrate, duration, frame rate, bit depth and per-track details. **Language hints** and links to external subtitles stay separate from the embedded subtitle filters. Sort by duration or bitrate, or filter by HDR or channels when those values are available.

## Find a collection or a complete series

Search for one movie or episode. Under **Filters → Torrent contents**, choose a filter to narrow the results your sources returned. Choose it again to clear it.

- **Multi-file** includes torrents with several listed files, a file index above zero, a larger parent folder, or a name suggesting a pack. A film plus a subtitle can qualify. **Multiple videos** appears when a file list shows two or more videos, which can include trailers and samples.
- For a movie such as *The Fellowship of the Ring*, try **Collections** to find likely trilogies, sagas and box sets. The result can still show the individual movie filename. Open it to see the parent name and total size when available.
- For an episode, **Complete** looks for a full-series label or a season range covering all known regular seasons. **Season packs** finds individual seasons and partial runs. These are clues from release names. Check for missing episodes before downloading.

Click the **folder badge** under a result to see all listed files, including subtitles and extras. The badge shows a video count when available and the file size alongside the folder total when both are known. An ≈ marks an estimate. If the torrent is in your library, the badge opens that transfer. If a source supplied only a hash or a Prowlarr link, the folder offers a separate lookup.

To download the whole listed folder, choose **Select all → Download ZIP**. This includes subtitles, extras and files hidden by a filter. The ZIP uses numbered filenames in one directory. For a single file, choose **Download**.

You can also check individual files. When a filter hides files, **Select visible** adds just the matches to your selection. The counter shows how many checked files are hidden. **Clear selection** clears all checks.

- **Add to Real-Debrid** confirms the torrent and requests only the checked files. ReelFiles verifies their paths, available sizes and torrent hash against the transfer. If it cannot identify every file uniquely, review the transfer and select files manually.
- Choose **Watch** or **Cast** for one video, **Download** for one file or **Download ZIP** for several files. Watch and Download can use matching playable links directly. Cast uses a Real-Debrid torrent file. When a transfer is needed, confirm it and keep the window open. The app checks readiness for about 30 seconds. After that, use **Refresh** to continue. Closing the window stops the pending action and leaves the transfer in your library.
- In an existing transfer, check a ready file to watch, cast or download it. If the torrent is waiting for selection, check the files and choose **Start transfer** or an action. Use **Add separately** for an omitted file in a completed transfer.

## Check a result before adding it

- **Torrent in library** means the torrent hash matches a transfer in the connected Real-Debrid account. The lookup covers all transfer pages and is reused for up to two minutes. Choose **Refresh library matches** for a fresh check. **View transfer** shows which files were selected and puts a unique matching filename first. A pack may contain more episodes than you selected.
- **RD cache** filters source reports separately from library matches. ReelFiles recognizes explicit Real-Debrid labels such as `[RD+]` and the AIOStreams formatter above. A missing report stays unknown. [Real-Debrid’s public API](https://api.real-debrid.com/) has no general cache lookup. Search and library matching are read-only.
- For an extra check, expand **Sources → Real-Debrid cache checks**. Use a trusted [StremThru](https://github.com/MunifTanjim/stremthru/blob/main/docs/api/torz.md) server with its Real-Debrid store already configured and enter that server’s proxy username and password. ReelFiles keeps your Real-Debrid token separate. **Auto-check via StremThru** above the results asks before enabling automatic checks for this session. Once all sources have responded, it sends unique hashes from the full search, which may include private indexer results. Disconnecting or reloading disables it. **Check via StremThru** asks first. In file details it checks one hash. Above the results, **Check all via StremThru** checks the entire search, including filtered rows. Reports can be stale. When supplied, individual track reports are matched by a unique filename within the torrent and checked against the exact byte count when available. Local inspection takes precedence.
- **Copy magnet** creates a hash-only magnet. This omits private tracker URLs and may be insufficient for private torrents. **Copy hash** copies the hexadecimal BitTorrent info hash. If a Prowlarr result only has a download link, use **Get torrent details from Prowlarr** to resolve it. The indexer may count a grab.
- **Show torrent contents** lists available names and sizes. Filter the list to find an episode or subtitle file. If you have only a hash, **Preview via iTorrents** asks before sending the hash to itorrents.net. Skip this for private torrents. ReelFiles checks the returned hash before showing any files. Some hashes have no public metadata.

## Test one torrent on Real-Debrid

In **File details**, **Live test on Real-Debrid** is separate from the read-only checks. It requires a connected account and a known torrent hash. Each run asks for confirmation. It can start a download of the entire torrent on your account and may trigger Real-Debrid rate limits. Keep ReelFiles open.

ReelFiles checks the full library again and skips an existing match. It adds a hash-only magnet, checks that the returned ID is new and matches the hash, selects all files if needed, reads the transfer status and requests deletion of that temporary transfer. Only a completed transfer at 100% counts as ready. Other statuses remain unknown. Results are reused for the same hash in this window for ten minutes. A fast completion indicates immediate availability at test time.

If ReelFiles cannot verify the transfer identity it leaves the transfer alone. A connection error or forced quit can leave a transfer on the account. If a warning appears, check **Library** for the indicated transfer before retrying.

## Save a search or file

Use **Favorite** below a title, episode or all-files query, or inside a real file’s details. Open **Favorites & history** from Browse or Library. Opening a saved search gets fresh results from your currently enabled sources. A saved result is located by source, filename and, when available, torrent hash and file index. If more than one file matches, ReelFiles asks you to choose. A saved Real-Debrid file reopens its transfer.

Favorites and the last 50 distinct searches stay in the local app or browser profile, separately from **Remember connections**. They include search text and may include filenames, source labels, hashes and transfer identifiers. Copying the portable executable leaves this data behind. You can remove individual items, clear the history and disable future recording in **History**.

## Use a file

- The cloud button opens **Add to Real-Debrid** options on search results, including playable streams. Results already in your library offer **View transfer**. ReelFiles uses a source's torrent hash, magnet or supported Prowlarr link when available. For AIOStreams, copy the current formatter above to include the hash, folder name and folder size when known.
- If the source supplied no torrent, paste its magnet or info hash to add one. For HTTPS links, **Save link to RD downloads** checks the host against Real-Debrid's supported domains after confirmation. This sends the full URL, which may contain private tokens, to Real-Debrid for a supported host. It can use traffic and create a download history entry. A saved host link gives access to that link only. It cannot identify a parent torrent.
- **Library** searches all transfer pages by name, status or hash. Sort the whole list before paging. If an episode is marked **Not selected** in a downloaded transfer, **Add separately** asks to create a new transfer for that torrent. Confirm the individual files in the new transfer. If Real-Debrid reuses the original transfer, try another source. ReelFiles keeps the original.
- **Watch** lets you choose audio and subtitle tracks the player exposes. It reads supported Matroska text subtitles from the playback stream. Image subtitles, complex styling and some codecs require an external player. With history enabled, ReelFiles remembers up to 100 playback positions locally. Clear history to remove them. The player also provides a local URL for an external player such as VLC. **Download** streams the original bytes with the original filename where available. No transcoding is performed.
- In desktop file details, **VLC** and **mpv** launch the installed player with a loopback stream. Use a standard installation or put the executable on PATH. Keep ReelFiles running.
- In search results, **Select visible playable files** selects the displayed streams. Inside a ready transfer, use **Select all files → Download ZIP**. For a partial transfer, **Select all available files** includes only the files Real-Debrid can serve. The archive streams one file at a time with numbered filenames to avoid duplicates. Keep the app open until the download finishes. Single and ZIP downloads show progress, cancellation, retry and **Continue in background**. Progress measures bytes sent to the download manager. Check its final save status. A ZIP request supports up to 20,000 distinct playable files.
- **Library → transfer → Delete transfer** asks for confirmation before removing the entire transfer from the connected Real-Debrid account. DMM casts are managed separately. Files previously downloaded to your computer are unaffected.

## Cast to Stremio with DMM

1. Open **Casts → [Set up DMM Cast](https://debridmediamanager.com/stremio)**. Sign in to Debrid Media Manager with the same Real-Debrid account you use in ReelFiles and install the add-on in Stremio.
2. Select a single video from a Real-Debrid torrent and choose **Cast**. Search results and folders use the matching transfer when available. If a new transfer is needed, ReelFiles asks before adding and selecting files. For an ambiguous match, open the transfer and select the video yourself. Direct streams without a torrent still support Watch and Download.
3. Check the exact file and destination. Use the title and episode picker or enter a Stremio video ID such as `movie/tt1254207` or `series/tt0903747:1:2`. DMM reads episode numbers from the filename. A manual ID cannot override DMM’s interpretation.
4. Choose **Cast via DMM** to send your Real-Debrid token, torrent hash, Real-Debrid file ID, IMDb ID and media type to debridmediamanager.com. DMM can create a temporary transfer, unlock the file and add a download history entry. DMM stores the cast. Open the same title or episode in Stremio and select your DMM Cast stream marked **Yours**.

You can quit ReelFiles after confirmation. Use **Casts → [Manage casts](https://debridmediamanager.com/stremio/manage)** to review or remove casts separately. If a request times out or DMM returns a different destination, check there before trying again. ReelFiles never automatically retries a cast. The integration uses DMM’s own per-file endpoint, which may change independently of ReelFiles.

## Build from source

For development, install Node.js 24.13 or later with npm and run `npm ci` in the project directory.

- `npm run package` builds a standalone app for the current OS and architecture under `release/`. On macOS the build uses a local ad hoc signature. To update an installed copy, quit ReelFiles and replace it with the rebuilt app.
- `npm run package:win` builds the single-file Windows x64 app at `release/ReelFiles-Portable-x64.exe`. The build machine needs [NSIS 3](https://nsis.sourceforge.io/) with `makensis` on the PATH. You can cross-build it from macOS.
- `npm start` builds and serves the [browser version](http://127.0.0.1:4377). Press Ctrl+C to stop it. Both launch modes bind to 127.0.0.1 and accept a `PORT` environment variable.
- `npm run check` checks formatting, runs tests and builds the client.
- Install a test browser with `npx playwright-core install chromium --only-shell`, then use `npm run test:ui` for the local provider scenarios. After packaging, `node --test test/desktop.e2e.js` starts the native artifact for this OS with a temporary profile. On Windows this test uses 7-Zip (`7z` on PATH) to check the packaged app separately from the portable launcher.

## Create a local demo

After `npm ci`, run `npm run demo` or give the comparison a title with `npm run demo -- "My Movie"`. Double-click `demo-local/ReelFiles.html` to open it offline. Run the command again to replace that file.

The demo generates fictional files for sorting, filtering and viewing track details. It uses no credentials, providers or media. The generator is a development tool. Git ignores the generated folder, and the browser build and desktop packages exclude it.

## Release builds

Pushing a branch named `release/v1.2.3` builds version `1.2.3` in GitHub Actions. Choose a higher three-part version for each new release. Each component must be between 0 and 65535 with no leading zeroes. The workflow sets the version in the build workspace only. Pushes to `main` and tags do not start a build.

Both jobs must succeed before the workflow prepares a private draft on GitHub. It uses Apple silicon and Windows x64 runners and produces **ReelFiles-macOS-arm64.zip**, **ReelFiles-Portable-x64.exe** and **SHA256SUMS.txt**. The workflow runs the server, UI and packaged startup tests on both operating systems. By default, the Mac build has an ad hoc signature and the Windows executable is unsigned. Both systems may warn on first launch.

To require signed releases, configure the GitHub Actions variable `SIGN_DESKTOP=true`. Set variables `MAC_IDENTITY` (Developer ID Application) and `APPLE_TEAM_ID`. Store the base64-encoded Mac certificate bundle and Windows code-signing certificate bundle in secrets `MAC_P12` and `WINDOWS_PFX`, with their respective secrets `MAC_PASSWORD` and `WINDOWS_PASSWORD`. Apple notarization uses secrets `APPLE_ID` and `APPLE_PASSWORD` (app-specific password). Limit release branch access to trusted maintainers. Signing mode requires valid credentials, a stapled Mac notarization ticket, and timestamped signatures on both Windows executables.

Review the draft and test both downloads before publishing it as the latest stable release. Pushing another commit to the same release branch refreshes the draft. Once the tag exists or the release is published, choose a new version.

## Integration boundaries

[Stremio streams](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md) and [Prowlarr search](https://prowlarr.com/docs/api/) are handled in `src/sources.js`. [Real-Debrid](https://api.real-debrid.com/) handles torrent state, file IDs and link generation. A different protocol can be added by validating the connection, implementing its search request and mapping results into the existing file shape. Keep private URLs on the server.

Tests use local services and a short Matroska video with an embedded subtitle track. No personal credentials are required.
