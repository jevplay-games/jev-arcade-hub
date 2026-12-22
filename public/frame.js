// Inside a Discord Activity the document may be framed only while its URL carries frame_id (server.js picks the CSP from
// it). A plain link to /terms or / would drop the query and Discord would show a blocked frame, so same-site links keep it.
const { search } = window.location;
if (new URLSearchParams(search).has('frame_id')) {
  for (const link of document.querySelectorAll('a[href^="/"]')) link.search = search;
}
