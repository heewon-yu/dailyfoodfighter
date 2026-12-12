#!/usr/bin/env node
/**
 * 블로그(/benefits/) 정적 빌드 후처리.
 *
 * 1) 생성된 HTML의 <head>에 구조화 데이터(JSON-LD)를 주입한다.
 *    - Svelte 5의 프리렌더 단계는 <svelte:head> 안의 <script> 태그를 만나면
 *      메모리 폭주로 빌드가 죽기 때문에, JSON-LD는 빌드 후 주입으로 처리한다.
 * 2) 제목·설명·OG/Twitter·robots 메타가 모두 있는지 검사하고, 없으면 빌드를 실패시킨다.
 *
 * 실행: EMBED_BENEFITS=1 npm run build:blog (package.json의 build:blog에서 자동 호출)
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SITE = 'https://dailyfoodfighter.com';

// 본문(FAQ 섹션)과 같은 문구를 그대로 넣는다. 본문과 어긋나면 리치 결과 대상에서 빠진다.
const BENEFITS_FAQ = [
  {
    q: '정부지원금은 어디서 찾아야 하나요?',
    a: '이 서비스에서는 정부24와 기업마당에 올라온 공식 공고를 모아 한 번에 검색할 수 있습니다. 출산·육아, 청년·취업, 주거·생활, 건강·돌봄, 창업·정책자금 6가지 주제로 나눠 보여줍니다.'
  },
  {
    q: '회원가입이나 주민등록번호 입력이 필요한가요?',
    a: '아니요. 로그인 없이 바로 검색할 수 있고 주민등록번호·사업자등록번호는 받지 않습니다. 내 조건(지역·연령·자녀)은 서버가 아니라 지금 쓰는 기기에만 저장됩니다.'
  },
  {
    q: '내 조건에 맞는 혜택만 볼 수 있나요?',
    a: '지역·출생연도·가구원 수·자녀 수·소득 기준을 입력하면 조건에 맞는 공고를 먼저 보여줍니다. 조건을 비워두면 전체 혜택을 봅니다.'
  },
  {
    q: '신청 자격이 되는지 확정해 주나요?',
    a: '아니요. 이 서비스의 필터와 매칭은 후보를 좁히는 탐색 도구이고, 실제 자격과 지원금 수령 여부는 공식 기관이 결정합니다. 최종 확인은 공고 원문에서 하세요.'
  },
  {
    q: '마감된 공고도 보이나요?',
    a: "신청기간이 끝난 것으로 확인된 공고는 기본으로 제외합니다. 다만 신청기간이 표시되지 않은 공고는 마감으로 단정하지 않고 '확인 필요'로 함께 보여줍니다."
  },
  {
    q: '정부가 운영하는 사이트인가요?',
    a: '아닙니다. 정부24·기업마당 등 공공데이터를 활용한 민간 정보 탐색 서비스이며, 정부·공공기관이 운영하는 사이트가 아닙니다.'
  },
  {
    q: '지역 지원금은 어디서 확인하나요?',
    a: '국가 공통 제도는 정부24와 복지로에서, 거주 시·군·구가 따로 운영하는 사업은 해당 지자체 홈페이지에서 확인합니다. 같은 사업이라도 지역별로 대상과 금액이 다를 수 있어 신청 전 공고 원문을 확인해야 합니다.'
  }
];

const faqJsonLd = {
  '@type': 'FAQPage',
  '@id': `${SITE}/benefits/#faq`,
  mainEntity: BENEFITS_FAQ.map(({ q, a }) => ({
    '@type': 'Question',
    name: q,
    acceptedAnswer: { '@type': 'Answer', text: a }
  }))
};

const pages = [
  {
    file: 'build/index.html',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebApplication',
          '@id': `${SITE}/benefits/#app`,
          name: '정부지원금·복지 찾기 (혜택찾기)',
          alternateName: '혜택찾기 — 청년지원금·출산육아·주거·소상공인 정책자금 검색',
          url: `${SITE}/benefits/`,
          description:
            '정부지원금·복지 혜택·청년지원금·출산육아·주거지원·소상공인 정책자금을 내 조건에 맞춰 검색하는 서비스입니다. 정부24·기업마당 공식 공고를 기반으로 하며 회원가입 없이 이용할 수 있습니다.',
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Any (웹 브라우저)',
          inLanguage: 'ko',
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' },
          isPartOf: { '@type': 'WebSite', '@id': `${SITE}/#website`, name: 'Everyday.zip', url: `${SITE}/` },
          publisher: {
            '@type': 'Organization',
            '@id': `${SITE}/#organization`,
            name: 'Everyday.zip',
            url: `${SITE}/`
          }
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Everyday.zip', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: '혜택찾기', item: `${SITE}/benefits/` }
          ]
        },
        faqJsonLd
      ]
    },
    required: [
      '<title>정부지원금·복지 찾기 | 청년지원금·출산육아·주거·소상공인 정책자금</title>',
      'name="description"',
      'name="robots"',
      'rel="canonical"',
      'property="og:title"',
      'property="og:description"',
      'property="og:image"',
      'property="og:url"',
      'name="twitter:card"',
      'name="twitter:title"',
      'name="twitter:description"',
      'name="twitter:image"'
    ],
    visibleText: BENEFITS_FAQ.map(({ q, a }) => q).concat([
      '정부24와 기업마당에 올라온 공식 공고를 모아 한 번에 검색할 수 있습니다.'
    ])
  },
  {
    file: 'build/privacy/index.html',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: '혜택찾기 개인정보 처리 안내',
      url: `${SITE}/benefits/privacy/`,
      inLanguage: 'ko',
      isPartOf: { '@type': 'WebApplication', name: '혜택찾기', url: `${SITE}/benefits/` },
      publisher: { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Everyday.zip', url: `${SITE}/` }
    },
    required: [
      '<title>혜택찾기 개인정보 처리 안내 | Everyday.zip</title>',
      'name="description"',
      'name="robots"',
      'rel="canonical"',
      'property="og:title"',
      'property="og:description"',
      'property="og:image"',
      'name="twitter:card"',
      'name="twitter:title"'
    ]
  }
];

let failed = false;

for (const page of pages) {
  if (!existsSync(page.file)) {
    console.error(`MISSING: ${page.file}`);
    failed = true;
    continue;
  }

  let html = readFileSync(page.file, 'utf8');
  const headEnd = html.indexOf('</head>');
  if (headEnd === -1) {
    console.error(`NO </head>: ${page.file}`);
    failed = true;
    continue;
  }

  const faqStyle = page.file === 'build/index.html' && !html.includes('faq-disclosure-v2.css')
    ? '<link rel="stylesheet" href="/assets/css/faq-disclosure-v2.css">\n' : '';
  const head = html.slice(0, headEnd) + faqStyle;
  const visible = html.slice(headEnd);
  const missing = page.required.filter((needle) => !head.includes(needle));
  if (missing.length) {
    console.error(`META MISSING in ${page.file}: ${missing.join(', ')}`);
    failed = true;
  }
  // 구조화 데이터의 질문·답변이 본문에도 그대로 있는지 확인한다(FAQPage 가이드 준수).
  if (page.visibleText) {
    const notRendered = page.visibleText.filter((text) => !visible.includes(text));
    if (notRendered.length) {
      console.error(`FAQ TEXT NOT VISIBLE in ${page.file}: ${notRendered.join(' / ')}`);
      failed = true;
    }
  }

  if (!head.includes('application/ld+json')) {
    const tag = `  <script type="application/ld+json">${JSON.stringify(page.jsonLd)}</script>\n`;
    html = head + tag + visible;
    writeFileSync(page.file, html);
    console.log(`JSON-LD injected: ${page.file}`);
  } else {
    if (faqStyle) writeFileSync(page.file, head + visible);
    console.log(`JSON-LD already present: ${page.file}`);
  }
}

if (failed) process.exit(1);
console.log('HEAD META OK: title, description, robots, canonical, OG, Twitter, JSON-LD');
