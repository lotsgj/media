// Which kit size limit applies to a media file (Content-Kit describe().mediaFileSizeLimits, MA-28), and the files over
// it. The limits and the check are the kit's; this only says what each file is used for.
//   sizeUseOf({ path, mime_type }) → 'acharya-portrait' | 'experience-card' | 'image' | 'audio' | 'deck' | null (not a media file)
//   sizeProblems(files, checkMediaFileSize) → ['<path>: <kit message>', …]
export function sizeUseOf({ path, mime_type: mime = '' }) {
  if (path.startsWith('image/profile/acharya/')) return 'acharya-portrait';
  if (/^image\/[^/]+\/experience-card\//.test(path)) return 'experience-card';
  if (path.startsWith('image/')) return 'image';
  if (path.startsWith('audio/')) return mime.startsWith('audio/') ? 'audio' : null;
  if (path.startsWith('deck/')) return path.endsWith('.json') ? 'deck' : null;
  return null;
}

export function sizeProblems(files, checkMediaFileSize) {
  const problems = [];
  for (const file of files) {
    const use = sizeUseOf(file);
    if (!use) continue;
    const result = checkMediaFileSize({ use, mimeType: file.mime_type, sizeBytes: file.size });
    if (!result.ok) problems.push(`${file.path}: ${result.message}`);
  }
  return problems;
}
