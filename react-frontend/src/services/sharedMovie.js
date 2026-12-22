/** The movie attached to a chat message, or null when it has since been deleted. */
export function getSharedMovie(message) {
  const movieId = Number(message?.sharedMovieId);
  if (!Number.isInteger(movieId) || movieId <= 0) return null;
  return { movieId, title: message.sharedMovieTitle, genre: message.sharedMovieGenre };
}
