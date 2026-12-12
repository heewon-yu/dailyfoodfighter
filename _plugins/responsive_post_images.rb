# frozen_string_literal: true

# 블로그 글 대표 이미지를 WebP <picture>로 감싼다 (2026-12-12).
#
# 글 본문의 <img src="/assets/images/<이름>.jpg">에 대해 _data/responsive_images.yml 에
# WebP 축소본이 등록돼 있으면 아래처럼 바꾼다. 등록되지 않은 이미지는 손대지 않는다.
#   <picture><source type="image/webp" srcset="...-800.webp 800w, ...-1200.webp 1200w" sizes="...">
#   <img ...원래 태그 그대로...></picture>
# WebP를 못 읽는 브라우저는 원래 JPEG를 받는다. 축소본은 scripts/build_responsive_images.py 가 만든다.
module ResponsivePostImages
  VARIANT_DIR = "/assets/images/responsive"
  # 본문 폭: .wrapper 최대 860px - 좌우 여백 40px
  SIZES = "(max-width: 860px) 100vw, 820px"
  IMG_TAG = %r{(?<!<picture>)<img\b[^>]*\bsrc="/assets/images/([a-z0-9-]+)\.jpg"[^>]*>}.freeze

  module_function

  def wrap(html, manifest)
    return html if manifest.nil? || manifest.empty?

    html.gsub(IMG_TAG) do |tag|
      widths = manifest[Regexp.last_match(1)]
      next tag unless widths.is_a?(Array) && !widths.empty?

      srcset = widths.map { |w| "#{VARIANT_DIR}/#{Regexp.last_match(1)}-#{w}.webp #{w}w" }.join(", ")
      %(<picture><source type="image/webp" srcset="#{srcset}" sizes="#{SIZES}">#{tag}</picture>)
    end
  end
end

Jekyll::Hooks.register :posts, :post_render do |post|
  post.output = ResponsivePostImages.wrap(post.output, post.site.data["responsive_images"])
end
