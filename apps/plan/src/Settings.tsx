import { useRef, useState } from 'react'
import { ArrowUpRight, ChevronRight, Download, Map, Upload } from 'lucide-react'
import { useApp, Out, Segmented } from './store'
import { allPlaces, cities } from './catalog'
import { readBackup, storageName } from './persist'
import { download, ymd, type Model } from './core'

export function Preferences() {
  const { model, unsafe, theme, setTheme, show, notify, restore } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Model>()
  const read = async (f: File) => {
    setPending(undefined)
    if (f.size > 10 * 1024 * 1024) return notify('10MB 이하인 모여 백업 파일만 선택해 주세요.')
    try {
      setPending(readBackup(await f.text()))
    } catch {
      notify('이 파일에서 모여 데이터를 확인할 수 없어요.')
    }
  }
  return (
    <div className="pad stack">
      <h3>화면 모드</h3>
      <Segmented
        data={{ auto: '기기 설정', light: '라이트', dark: '다크' }}
        value={theme}
        change={setTheme}
        label="화면 모드"
      />
      <section className="stack-sm">
        <h3>기록 백업과 복원</h3>
        <p>
          여행 {model.trips.length}개와 저장한 장소 {model.saved.length}곳이 이 브라우저에 있어요. 다른
          기기나 브라우저로 옮기려면 백업 파일을 저장해 주세요.
        </p>
        <small>
          방문 기록과 사이트 데이터를 지우거나 비공개 창을 닫으면 기록이 사라질 수 있어요. 백업 파일에는
          지출과 메모가 포함되니 안전하게 보관하세요.
        </small>
        {unsafe && (
          <button
            className="outline"
            onClick={() => {
              try {
                const s = localStorage.getItem(storageName)
                if (s) download('moyeo-원본.json', s, 'application/json')
                else notify('기기에 저장된 원본이 없어요.')
              } catch {
                notify('저장 공간에 접근할 수 없어요.')
              }
            }}
          >
            기존 원본 파일 받기
          </button>
        )}
        <div className="row stretch">
          <button
            className="outline"
            onClick={() =>
              download('moyeo-' + ymd() + '.json', JSON.stringify(model, null, 2), 'application/json')
            }
          >
            <Download size={16} />
            백업 저장
          </button>
          <button className="outline" onClick={() => file.current?.click()}>
            <Upload size={16} />
            불러오기
          </button>
        </div>
        <input
          type="file"
          hidden
          ref={file}
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void read(f)
            e.target.value = ''
          }}
        />
        {pending && (
          <div className="info-box stack-sm">
            <strong>
              여행 {pending.trips.length}개 · 저장한 장소 {pending.saved.length}곳
            </strong>
            <p className="warn">복원하면 지금 기기의 모여 기록을 백업 내용으로 교체해요.</p>
            <div className="row stretch">
              <button className="outline" onClick={() => setPending(undefined)}>
                취소
              </button>
              <button className="primary" onClick={() => restore(pending)}>
                교체하고 복원
              </button>
            </div>
          </div>
        )}
      </section>
      <div className="link-list">
        <button onClick={() => show({ kind: 'guidance' })}>
          동선과 이동 시간 계산 방법
          <ChevronRight />
        </button>
        <button onClick={() => show({ kind: 'about' })}>
          모여 정보와 출처
          <ChevronRight />
        </button>
        <Out to="/">
          Everyday.zip 홈<ArrowUpRight />
        </Out>
      </div>
      <small>
        휴대폰 브라우저의 공유 또는 메뉴에서 ‘홈 화면에 추가’를 선택하면 앱처럼 열 수 있어요.
      </small>
    </div>
  )
}
export function About() {
  const { city, show } = useApp()
  return (
    <div className="pad stack">
      <div>
        <h2>모두의여행 · 모여</h2>
        <p>
          아시아 {cities.length}개 도시 · 추천 장소 {allPlaces.length}곳
        </p>
      </div>
      <section className="stack-sm">
        <h3>{city.name} 여행 정보</h3>
        <div className="link-list">
          {city.sources.map(([name, url]) => (
            <Out key={url} to={url}>
              {name}
              <ArrowUpRight />
            </Out>
          ))}
        </div>
        <small>
          편집한 도시 정보와 추천 장소는 상시 영업이나 등급 유지를 보장하지 않아요. 예약과 방문 전 각
          장소의 공식 안내를 확인하세요.
        </small>
      </section>
      <div className="stack-sm">
        <h3>데이터와 개인 정보</h3>
        <p>
          일정, 지출, 동행자 이름은 브라우저에만 저장해요. 날씨·영업 시간·입장 조건은 현지 사정에 따라
          달라질 수 있어요.
        </p>
        <p>
          지도를 보면 OpenStreetMap에 지도 범위, 도보·차량 동선을 계산하면 OSRM에 좌표, 환율을 조회하면
          환율 제공처에 통화 코드가 전달돼요. 외부 링크는 해당 사이트의 정책이 적용돼요.
        </p>
        <p>
          여행자 가이드의 식당은 Wikivoyage 기여자가 제공한 상호·주소·좌표를 정리했어요. 개별 원문과 수정
          이력은 각 항목에서 볼 수 있어요. 타베로그와 미쉐린 가이드는 해당 사이트에서 직접 확인할 수
          있도록 링크해요.
        </p>
      </div>
      <div className="link-list">
        <Out to="/plan/credits">
          사진과 라이선스
          <ArrowUpRight />
        </Out>
        <Out to="/plan/licenses/Pretendard.txt">
          Pretendard 글꼴
          <ArrowUpRight />
        </Out>
        <Out to="https://fxratesapi.com/">
          FXRatesAPI · 실시간 조회 환율
          <ArrowUpRight />
        </Out>
        <Out to="https://frankfurter.dev/">
          Frankfurter · 참고 환율
          <ArrowUpRight />
        </Out>
        <Out to="https://en.wikivoyage.org/">
          Wikivoyage · CC BY-SA 4.0
          <ArrowUpRight />
        </Out>
        <button onClick={() => show({ kind: 'guidance' })}>
          지도와 경로 계산
          <ChevronRight />
        </button>
      </div>
    </div>
  )
}
