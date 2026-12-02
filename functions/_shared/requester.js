/** 원본 IP를 저장하지 않는 짧은 요청자 식별자. */
export async function anonymizedRequester(request, namespace) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!ip) return 'anon';
  try {
    const data = new TextEncoder().encode(`${namespace}:${ip}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return 'ip:' + [...new Uint8Array(digest)]
      .slice(0, 6)
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join('');
  } catch (error) {
    return 'anon';
  }
}
