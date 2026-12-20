/** A realistic Reddit post object as the API returns it (trimmed). Tests override fields. */
export function redditPost(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 't3_1abcde',
    subreddit: 'SideProject',
    title: 'I built a kanban board with real-time sync for my portfolio',
    selftext:
      'It uses **websockets** and Postgres. Looking for feedback on whether this is ' +
      'a good portfolio project. [Repo](https://github.com/alice/kanban)',
    score: 25,
    num_comments: 9,
    created_utc: 1738411200, // 2025-02-01T12:00:00Z
    permalink: '/r/SideProject/comments/1abcde/i_built_a_kanban_board/',
    url: 'https://www.reddit.com/r/SideProject/comments/1abcde/i_built_a_kanban_board/',
    is_self: true,
    over_18: false,
    stickied: false,
    removed_by_category: null,
    author: 'alice', // present in the API, deliberately not stored
    ...overrides,
  };
}
