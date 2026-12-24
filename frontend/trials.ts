export const sources={direct:'Trực tiếp / khác',facebook:'Facebook',instagram:'Instagram',tiktok:'TikTok',
  chodev:'Chợ Dev',linkedin:'LinkedIn',zalo:'Zalo'}
export const interests={Trial:'Dùng thử 14 ngày',Demo:'Đặt lịch demo',Basic:'Báo giá Basic',Pro:'Báo giá Pro'}
export type Interest=keyof typeof interests
export type Source=keyof typeof sources

// Only keep a known campaign channel. Never persist a URL, search text or an identifier.
export function channel(search:string,referrer:string):Source{
  const source=new URLSearchParams(search).get('utm_source')?.trim().toLowerCase()
  if(source&&Object.hasOwn(sources,source))return source as Source
  try{
    const host=new URL(referrer).hostname
    for(const [domain,key] of Object.entries({'facebook.com':'facebook','instagram.com':'instagram',
      'tiktok.com':'tiktok','chodev.pro':'chodev','linkedin.com':'linkedin','zalo.me':'zalo'}))
      if(host===domain||host.endsWith('.'+domain))return key as Source
  }catch{ /* No referrer, including privacy-preserving browsers. */ }
  return 'direct'
}
