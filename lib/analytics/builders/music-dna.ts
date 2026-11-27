import type { AnalyticsScrobble } from '../core/types.ts'
import { dateToOrdinal, getZonedDateParts, ordinalToDate } from '../core/date-utils.ts'
import { normalizeMetadata } from '../core/normalize.ts'

export type MusicTag = { name: string; count: number }
export type ArtistTagProfile = { artist: string; tags: MusicTag[] }

export type MusicDna = {
  totalScrobbles: number
  archetype: { name: string; description: string }
  dimensions: Array<{ key: string; label: string; score: number; explanation: string }>
  tagCoverage: { artistsCovered: number; artistsTotal: number; scrobblesCovered: number; coveragePercent: number }
  topTags: Array<{ tag: string; score: number; share: number }>
  genres: Array<{ genre: string; plays: number; share: number }>
  artistConcentration: { topArtistShare: number; top3Share: number; top5Share: number; top10Share: number }
  topArtists: Array<{ artist: string; scrobbles: number; share: number; tags: string[] }>
  eras: Array<{ decade: string; plays: number; albums: number; share: number }>
  evolution: Array<{ month: string; total: number; genres: Array<{ genre: string; share: number }> }>
  listeningClock: {
    dayparts: Array<{ period: string; startHour: number; endHour: number; scrobbles: number; share: number }>
    weekdayAverage: number
    weekendAverage: number
    weekendLiftPercent: number | null
    peakHour: number | null
    peakWeekday: string | null
  }
  sessionAnalytics: {
    count: number
    medianScrobbles: number
    medianDurationMinutes: number
    averageScrobbles: number
    buckets: Array<{ label: string; sessions: number }>
  }
  periodComparison: Array<{
    key: '30d' | '90d' | '12m' | 'all'
    label: string
    currentScrobbles: number
    previousScrobbles: number | null
    changePercent: number | null
    averagePerDay: number
    topArtist: string | null
  }>
  network: { nodes: Array<{ id: string; artist: string; genre: string; scrobbles: number }>; edges: Array<{ source: string; target: string }> }
  insights: Array<{ title: string; detail: string; kind: 'positive' | 'neutral' | 'attention' }>
}

const TIME_ZONE = 'Europe/Warsaw'
const WEEKDAYS = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela']
const SESSION_GAP_SECONDS = 30 * 60

const GENRE_RULES: Array<{ genre: string; matches: string[] }> = [
  { genre: 'Hip-hop / Rap', matches: ['hip-hop', 'hip hop', 'rap', 'trap', 'boom bap', 'drill', 'grime'] },
  { genre: 'Rock', matches: ['rock', 'alternative', 'indie rock', 'punk', 'grunge', 'post-rock', 'hard rock', 'shoegaze'] },
  { genre: 'Metal', matches: ['metal', 'metalcore', 'deathcore', 'black metal', 'death metal', 'doom', 'thrash'] },
  { genre: 'Electronic', matches: ['electronic', 'techno', 'house', 'edm', 'trance', 'drum and bass', 'dubstep', 'ambient', 'idm'] },
  { genre: 'Pop', matches: ['pop', 'synthpop', 'art pop', 'dance-pop', 'k-pop', 'j-pop'] },
  { genre: 'R&B / Soul', matches: ['r&b', 'rnb', 'soul', 'funk', 'neo-soul', 'rhythm and blues'] },
  { genre: 'Jazz', matches: ['jazz', 'bebop', 'fusion', 'swing'] },
  { genre: 'Classical', matches: ['classical', 'orchestral', 'baroque', 'opera', 'chamber music'] },
  { genre: 'Folk / Country', matches: ['folk', 'country', 'bluegrass', 'americana', 'singer-songwriter'] },
  { genre: 'Reggae', matches: ['reggae', 'ska', 'dub', 'dancehall'] },
]
const IGNORED_TAGS = new Set([
  'seen live', 'favorites', 'favourites', 'favorite', 'favourite', 'love', 'awesome',
  'beautiful', 'male vocalists', 'female vocalists', 'spotify', 'youtube', 'owned',
  'my music', 'albums i own', 'seenlive', 'under 2000 listeners',
])

function pct(value: number, total: number) {
  return total > 0 ? Math.round((value / total) * 1000) / 10 : 0
}

function genreForTags(tags: MusicTag[]): string {
  for (const tag of tags) {
    const normalized = normalizeMetadata(tag.name)
    if (IGNORED_TAGS.has(normalized)) continue
    const found = GENRE_RULES.find((rule) =>
      rule.matches.some((candidate) => normalized === candidate || normalized.includes(candidate)),
    )
    if (found) return found.genre
  }
  return 'Other'
}

function topTagList(tags: MusicTag[]) {
  return tags
    .filter((tag) => tag.name.trim() && !IGNORED_TAGS.has(normalizeMetadata(tag.name)))
    .slice()
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 12)
}

function median(values: number[]) {
  if (!values.length) return 0
  const sorted = values.slice().sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export function buildMusicDna(
  input: AnalyticsScrobble[],
  artistTagProfiles: ArtistTagProfile[],
  albumYears: Map<string, number> = new Map(),
  now = new Date(),
): MusicDna {
  const scrobbles = input
    .filter((item) =>
      item &&
      typeof item.artist === 'string' &&
      item.artist.trim().length > 0 &&
      typeof item.track === 'string' &&
      Number.isFinite(item.uts) &&
      item.uts > 0,
    )
    .slice()
    .sort((a, b) => a.uts - b.uts)

  const artistCounts = new Map<string, { artist: string; scrobbles: number }>()
  const monthGenreCounts = new Map<string, Map<string, number>>()
  const hourCounts = Array.from({ length: 24 }, () => 0)
  const weekdayCounts = Array.from({ length: 7 }, () => 0)
  const dailyScrobbleCounts = new Map<string, number>()
  const daypartCounts = [0, 0, 0, 0]
  const eraCounts = new Map<string, { plays: number; albums: Set<string> }>()
  const sessions: Array<{ scrobbles: number; durationMinutes: number }> = []
  const tagProfiles = new Map<string, MusicTag[]>()

  for (const profile of artistTagProfiles) {
    const key = normalizeMetadata(profile.artist)
    const tags = topTagList(profile.tags)
    if (key && tags.length) tagProfiles.set(key, tags)
  }

  for (const item of scrobbles) {
    const key = normalizeMetadata(item.artist)
    const current = artistCounts.get(key)
    if (current) current.scrobbles += 1
    else artistCounts.set(key, { artist: item.artist.trim(), scrobbles: 1 })
  }

  let coveredScrobbles = 0
  const tagScores = new Map<string, number>()
  const artistGenre = new Map<string, string>()
  for (const [key, count] of artistCounts) {
    const tags = tagProfiles.get(key) ?? []
    if (!tags.length) continue
    const totalTagCount = tags.reduce((sum, tag) => sum + Math.max(0, tag.count), 0)
    for (const tag of tags) {
      const normalized = normalizeMetadata(tag.name)
      if (!normalized || IGNORED_TAGS.has(normalized)) continue
      const weight = totalTagCount > 0 ? tag.count / totalTagCount : 1 / tags.length
      tagScores.set(normalized, (tagScores.get(normalized) ?? 0) + count.scrobbles * weight)
    }
    artistGenre.set(key, genreForTags(tags))
  }
  for (const item of scrobbles) {
    if (tagProfiles.has(normalizeMetadata(item.artist))) coveredScrobbles += 1
  }

  let sessionStart = 0
  for (let index = 0; index < scrobbles.length; index += 1) {
    const item = scrobbles[index]
    const artistKey = normalizeMetadata(item.artist)

    const parts = getZonedDateParts(item.uts * 1000, TIME_ZONE)
    hourCounts[parts.hour] += 1
    weekdayCounts[parts.weekday] += 1
    dailyScrobbleCounts.set(parts.date, (dailyScrobbleCounts.get(parts.date) ?? 0) + 1)
    const daypartIndex = parts.hour < 6 ? 0 : parts.hour < 12 ? 1 : parts.hour < 18 ? 2 : 3
    daypartCounts[daypartIndex] += 1

    const month = String(parts.year) + '-' + String(parts.month).padStart(2, '0')
    const genre = artistGenre.get(artistKey) ?? 'Unclassified'
    const monthBucket = monthGenreCounts.get(month) ?? new Map<string, number>()
    monthBucket.set(genre, (monthBucket.get(genre) ?? 0) + 1)
    monthGenreCounts.set(month, monthBucket)

    const albumKey = item.album ? artistKey + '::' + normalizeMetadata(item.album) : ''
    const year = albumYears.get(albumKey)
    if (year && year >= 1900 && year <= 2050) {
      const decade = Math.floor(year / 10) * 10
      const key = String(decade) + 's'
      const bucket = eraCounts.get(key) ?? { plays: 0, albums: new Set<string>() }
      bucket.plays += 1
      bucket.albums.add(albumKey)
      eraCounts.set(key, bucket)
    }

    if (index > 0 && item.uts - scrobbles[index - 1].uts > SESSION_GAP_SECONDS) {
      const first = scrobbles[sessionStart]
      const last = scrobbles[index - 1]
      sessions.push({
        scrobbles: index - sessionStart,
        durationMinutes: Math.max(0, (last.uts - first.uts) / 60),
      })
      sessionStart = index
    }
  }

  if (scrobbles.length) {
    const first = scrobbles[sessionStart]
    const last = scrobbles[scrobbles.length - 1]
    sessions.push({
      scrobbles: scrobbles.length - sessionStart,
      durationMinutes: Math.max(0, (last.uts - first.uts) / 60),
    })
  }

  const total = scrobbles.length
  const sortedArtists = [...artistCounts.values()].sort(
    (a, b) => b.scrobbles - a.scrobbles || a.artist.localeCompare(b.artist),
  )
  const uniqueArtists = sortedArtists.length
  const uniqueTracks = new Set(scrobbles.map((item) => normalizeMetadata(item.artist) + '::' + normalizeMetadata(item.track))).size
  const topFiveShare = pct(sortedArtists.slice(0, 5).reduce((sum, item) => sum + item.scrobbles, 0), total)
  const topThreeShare = pct(sortedArtists.slice(0, 3).reduce((sum, item) => sum + item.scrobbles, 0), total)
  const topTenShare = pct(sortedArtists.slice(0, 10).reduce((sum, item) => sum + item.scrobbles, 0), total)
  const topArtistShare = pct(sortedArtists[0]?.scrobbles ?? 0, total)

  const tags = [...tagScores.entries()]
    .map(([tag, score]) => ({ tag, score: Math.round(score * 10) / 10, share: pct(score, [...tagScores.values()].reduce((sum, value) => sum + value, 0)) }))
    .sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag))
    .slice(0, 20)

  const genreScores = new Map<string, number>()
  for (const [key, count] of artistCounts) {
    const genre = artistGenre.get(key)
    if (!genre || genre === 'Other') continue
    genreScores.set(genre, (genreScores.get(genre) ?? 0) + count.scrobbles)
  }
  const genreTotal = [...genreScores.values()].reduce((sum, value) => sum + value, 0)
  const genres = [...genreScores.entries()]
    .map(([genre, plays]) => ({ genre, plays, share: pct(plays, genreTotal) }))
    .sort((a, b) => b.plays - a.plays)

  const coveredArtistCount = sortedArtists.filter((item) => tagProfiles.has(normalizeMetadata(item.artist))).length
  const tagCoverage = {
    artistsCovered: coveredArtistCount,
    artistsTotal: uniqueArtists,
    scrobblesCovered: coveredScrobbles,
    coveragePercent: pct(coveredScrobbles, total),
  }

  const diversityValues = [...artistCounts.values()].map((item) => item.scrobbles)
  const entropy = total > 0
    ? -diversityValues.reduce((sum, count) => {
        const probability = count / total
        return sum + probability * Math.log(probability)
      }, 0)
    : 0
  const maxEntropy = uniqueArtists > 1 ? Math.log(uniqueArtists) : 0
  const diversityScore = maxEntropy > 0 ? Math.round((entropy / maxEntropy) * 100) : 0
  const explorationScore = Math.min(100, Math.round((uniqueArtists / Math.max(total, 1)) * 1000))
  const loyaltyScore = topFiveShare
  const repetitionScore = Math.min(100, Math.round(((total - uniqueTracks) / Math.max(total, 1)) * 100))
  const dimensions = [
    { key: 'exploration', label: 'Eksploracja', score: explorationScore, explanation: 'Liczba różnych artystów w przeliczeniu na 1000 scrobble’i.' },
    { key: 'diversity', label: 'Różnorodność', score: diversityScore, explanation: 'Równowaga pomiędzy udziałami wykonawców (entropia Shannona).' },
    { key: 'loyalty', label: 'Przywiązanie', score: loyaltyScore, explanation: 'Udział pięciu najczęściej słuchanych artystów.' },
    { key: 'repetition', label: 'Powracanie', score: repetitionScore, explanation: 'Udział powtórzonych odsłuchów utworów w całej historii.' },
  ]
  let archetype = { name: 'The Explorer', description: 'Często sięgasz po nowych wykonawców i szeroko eksplorujesz katalog muzyki.' }
  if (loyaltyScore >= 55 && diversityScore < 55) {
    archetype = { name: 'The Loyalist', description: 'Duża część Twoich odsłuchów wraca do niewielkiej grupy ulubionych artystów.' }
  } else if (diversityScore >= 78 && explorationScore >= 45) {
    archetype = { name: 'The Omnivore', description: 'Słuchasz wielu wykonawców, a Twoja uwaga rozkłada się dość równomiernie.' }
  } else if (loyaltyScore >= 60) {
    archetype = { name: 'The Specialist', description: 'Masz wyraźne muzyczne centra ciężkości i często wracasz do swoich ulubieńców.' }
  } else if (explorationScore < 20 && repetitionScore > 45) {
    archetype = { name: 'The Repeater', description: 'Lubisz wracać do znanych utworów i budować długie relacje z muzyką.' }
  }

  const topArtistRows = sortedArtists.slice(0, 10).map((item) => {
    const artistKey = normalizeMetadata(item.artist)
    const tagsForArtist = tagProfiles.get(artistKey) ?? []
    return {
      artist: item.artist,
      scrobbles: item.scrobbles,
      share: pct(item.scrobbles, total),
      tags: tagsForArtist.slice(0, 3).map((tag) => tag.name),
    }
  })

  const eras = [...eraCounts.entries()]
    .map(([decade, value]) => ({
      decade,
      plays: value.plays,
      albums: value.albums.size,
      share: pct(value.plays, [...eraCounts.values()].reduce((sum, item) => sum + item.plays, 0)),
    }))
    .sort((a, b) => a.decade.localeCompare(b.decade))

  const genreTotalsByMonth = [...monthGenreCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-36)
    .map(([month, counts]) => {
      const monthTotal = [...counts.values()].reduce((sum, value) => sum + value, 0)
      return {
        month,
        total: monthTotal,
        genres: [...counts.entries()]
          .filter(([genre]) => genre !== 'Unclassified')
          .map(([genre, plays]) => ({ genre, share: pct(plays, monthTotal) }))
          .sort((a, b) => b.share - a.share)
          .slice(0, 5),
      }
    })

  const periods: Array<{ key: '30d' | '90d' | '12m' | 'all'; label: string; days: number | null }> = [
    { key: '30d', label: '30 dni', days: 30 },
    { key: '90d', label: '90 dni', days: 90 },
    { key: '12m', label: '12 miesięcy', days: 365 },
    { key: 'all', label: 'Cała historia', days: null },
  ]
  const nowMs = now.getTime()
  const periodComparison = periods.map((period) => {
    const cutoff = period.days === null ? 0 : Math.floor(nowMs / 1000) - period.days * 86400
    const previousCutoff = period.days === null ? 0 : cutoff - period.days * 86400
    const current = period.days === null
      ? scrobbles
      : scrobbles.filter((item) => item.uts >= cutoff)
    const previous = period.days === null
      ? []
      : scrobbles.filter((item) => item.uts >= previousCutoff && item.uts < cutoff)
    const top = new Map<string, { name: string; count: number }>()
    for (const item of current) {
      const key = normalizeMetadata(item.artist)
      const value = top.get(key)
      if (value) value.count += 1
      else top.set(key, { name: item.artist, count: 1 })
    }
    const topArtist = [...top.values()].sort((a, b) => b.count - a.count)[0]?.name ?? null
    return {
      key: period.key,
      label: period.label,
      currentScrobbles: current.length,
      previousScrobbles: period.days === null ? null : previous.length,
      changePercent: period.days === null || previous.length === 0
        ? null
        : Math.round(((current.length - previous.length) / previous.length) * 1000) / 10,
      averagePerDay: period.days === null
        ? Math.round((current.length / Math.max(1, (nowMs / 1000 - (scrobbles[0]?.uts ?? nowMs / 1000)) / 86400)) * 10) / 10
        : Math.round((current.length / period.days) * 10) / 10,
      topArtist,
    }
  })

  const activeDates = [...dailyScrobbleCounts.keys()].sort()
  const weekdayCalendarDays = Array.from({ length: 7 }, () => 0)
  if (activeDates.length) {
    const firstOrdinal = dateToOrdinal(activeDates[0])
    const lastOrdinal = dateToOrdinal(activeDates[activeDates.length - 1])
    for (let ordinal = firstOrdinal; ordinal <= lastOrdinal; ordinal += 1) {
      const date = ordinalToDate(ordinal)
      const localNoon = new Date(date + 'T12:00:00.000Z')
      const weekday = getZonedDateParts(localNoon, TIME_ZONE).weekday
      weekdayCalendarDays[weekday] += 1
    }
  }
  const weekdayDays = weekdayCalendarDays.slice(0, 5).reduce((sum, item) => sum + item, 0)
  const weekendDays = weekdayCalendarDays[5] + weekdayCalendarDays[6]
  const weekdayAverage = weekdayDays
    ? weekdayCounts.slice(0, 5).reduce((sum, item) => sum + item, 0) / weekdayDays
    : 0
  const weekendAverage = weekendDays
    ? (weekdayCounts[5] + weekdayCounts[6]) / weekendDays
    : 0
  const weekendLiftPercent = weekdayAverage > 0 && weekendDays > 0
    ? Math.round(((weekendAverage - weekdayAverage) / weekdayAverage) * 1000) / 10
    : null
  const daypartDefinitions = [
    { period: 'Noc', startHour: 0, endHour: 6 },
    { period: 'Poranek', startHour: 6, endHour: 12 },
    { period: 'Popołudnie', startHour: 12, endHour: 18 },
    { period: 'Wieczór', startHour: 18, endHour: 24 },
  ]
  const dayparts = daypartDefinitions.map((item, index) => ({
    ...item,
    scrobbles: daypartCounts[index],
    share: pct(daypartCounts[index], total),
  }))
  const peakHour = total ? hourCounts.indexOf(Math.max(...hourCounts)) : null
  const peakWeekday = total ? WEEKDAYS[weekdayCounts.indexOf(Math.max(...weekdayCounts))] : null

  const durations = sessions.map((item) => item.durationMinutes)
  const buckets = [
    { label: '<15 min', min: 0, max: 15 },
    { label: '15–30 min', min: 15, max: 30 },
    { label: '30–60 min', min: 30, max: 60 },
    { label: '1–2 godz.', min: 60, max: 120 },
    { label: '2+ godz.', min: 120, max: Number.POSITIVE_INFINITY },
  ].map((bucket) => ({
    label: bucket.label,
    sessions: sessions.filter((item) => item.durationMinutes >= bucket.min && item.durationMinutes < bucket.max).length,
  }))
  const sessionAnalytics = {
    count: sessions.length,
    medianScrobbles: median(sessions.map((item) => item.scrobbles)),
    medianDurationMinutes: median(durations),
    averageScrobbles: sessions.length ? Math.round((total / sessions.length) * 10) / 10 : 0,
    buckets,
  }

  const networkNodes = topArtistRows.slice(0, 12).map((item, index) => ({
    id: String(index),
    artist: item.artist,
    genre: artistGenre.get(normalizeMetadata(item.artist)) ?? 'Unclassified',
    scrobbles: item.scrobbles,
  }))
  const networkEdges: Array<{ source: string; target: string }> = []
  for (let i = 0; i < networkNodes.length; i += 1) {
    for (let j = i + 1; j < networkNodes.length; j += 1) {
      if (networkNodes[i].genre !== 'Unclassified' && networkNodes[i].genre === networkNodes[j].genre) {
        networkEdges.push({ source: networkNodes[i].id, target: networkNodes[j].id })
      }
    }
  }

  const insights: MusicDna['insights'] = []
  if (total >= 30 && peakHour !== null) {
    const peakDaypart = dayparts.slice().sort((a, b) => b.scrobbles - a.scrobbles)[0]
    insights.push({
      title: 'Twój muzyczny prime time',
      detail: 'Najwięcej scrobble’i przypada na porę: ' + peakDaypart.period.toLocaleLowerCase('pl-PL') + ', a szczytowa godzina to ' + String(peakHour).padStart(2, '0') + ':00.',
      kind: 'neutral',
    })
  }
  if (total >= 100 && sortedArtists[0]) {
    insights.push({
      title: 'Artysta, do którego wracasz',
      detail: sortedArtists[0].artist + ' odpowiada za ' + pct(sortedArtists[0].scrobbles, total).toLocaleString('pl-PL') + '% wszystkich scrobble’i.',
      kind: 'neutral',
    })
  }
  if (total >= 100 && weekendLiftPercent !== null) {
    insights.push({
      title: weekendLiftPercent >= 15 ? 'Weekendowy tryb słuchania' : 'Równy rytm tygodnia',
      detail: weekendLiftPercent >= 15
        ? 'W weekendy zapisujesz średnio o ' + weekendLiftPercent.toLocaleString('pl-PL') + '% więcej scrobble’i dziennie niż od poniedziałku do piątku.'
        : weekendLiftPercent <= -15
          ? 'W dni robocze słuchasz średnio o ' + Math.abs(weekendLiftPercent).toLocaleString('pl-PL') + '% częściej niż w weekendy.'
          : 'Twoja aktywność w weekendy i dni robocze jest zbliżona.',
      kind: 'neutral',
    })
  }
  if (tagCoverage.coveragePercent >= 50 && genres[0]) {
    insights.push({
      title: 'Twój muzyczny rdzeń',
      detail: 'Najmocniejszy styl w zmapowanym profilu to ' + genres[0].genre + ' (' + genres[0].share.toLocaleString('pl-PL') + '% sklasyfikowanych scrobble’i).',
      kind: 'positive',
    })
  }
  if (tagCoverage.coveragePercent < 35) {
    insights.push({
      title: 'Profil gatunków w trakcie budowania',
      detail: 'Tagi Last.fm obejmują na razie ' + tagCoverage.coveragePercent.toLocaleString('pl-PL') + '% Twoich scrobble’i. Więcej wykonawców zostanie sklasyfikowanych po odświeżeniu cache.',
      kind: 'attention',
    })
  }
  if (sessions.length && sessionAnalytics.medianScrobbles >= 10) {
    insights.push({
      title: 'Długie sesje',
      detail: 'Typowa sesja obejmuje około ' + Math.round(sessionAnalytics.medianScrobbles) + ' scrobble’i.',
      kind: 'positive',
    })
  }

  return {
    totalScrobbles: total,
    archetype,
    dimensions,
    tagCoverage,
    topTags: tags,
    genres,
    artistConcentration: {
      topArtistShare,
      top3Share: topThreeShare,
      top5Share: topFiveShare,
      top10Share: topTenShare,
    },
    topArtists: topArtistRows,
    eras,
    evolution: genreTotalsByMonth,
    listeningClock: { dayparts, weekdayAverage, weekendAverage, weekendLiftPercent, peakHour, peakWeekday },
    sessionAnalytics,
    periodComparison,
    network: { nodes: networkNodes, edges: networkEdges },
    insights,
  }
}
