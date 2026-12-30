export function isAdminConfirmedSongPartChange(selectedSong, typedTitle) {
  return Boolean(selectedSong && typedTitle.trim() === selectedSong.title);
}
