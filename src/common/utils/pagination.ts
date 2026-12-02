export function buildPagination(query: any) {
  if (!query?.pageLess) {
    const page = Math.max(1, Number(query?.page) || 1);
    const take = Math.min(100, Number(query?.limit) || 20);
    return { skip: (page - 1) * take, take, page };
  }
  return { skip: 0, take: 10000, page: 1, pageLess: true };
}
