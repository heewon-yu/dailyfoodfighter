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

  def variant_set(path, manifest, baseurl)
    match = %r{\A/assets/images/([a-z0-9-]+)\.jpg\z}.match(path.to_s)
    return unless match && manifest

    widths = manifest[match[1]]
    return unless widths.is_a?(Array) && !widths.empty?

    {
      "srcset" => widths.map { |w| "#{baseurl}#{VARIANT_DIR}/#{match[1]}-#{w}.webp #{w}w" }.join(", "),
      "sizes" => SIZES
    }
  end

  def wrap(html, manifest, baseurl)
    # 빈 YAML 파일은 false로 파싱되므로 Hash 여부까지 확인한다(2026-12-16).
    return html unless manifest.is_a?(Hash) && !manifest.empty?

    html.gsub(IMG_TAG) do |tag|
      variant = variant_set("/assets/images/#{Regexp.last_match(1)}.jpg", manifest, baseurl)
      next tag unless variant

      %(<picture><source type="image/webp" srcset="#{variant.fetch("srcset")}" sizes="#{variant.fetch("sizes")}">#{tag}</picture>)
    end
  end
end

module ResponsivePostImageFilters
  def responsive_post_variant(path, manifest, baseurl = "")
    ResponsivePostImages.variant_set(path, manifest, baseurl)
  end
end

Liquid::Template.register_filter(ResponsivePostImageFilters)

Jekyll::Hooks.register :posts, :post_render do |post|
  post.output = ResponsivePostImages.wrap(post.output, post.site.data["responsive_images"], post.site.baseurl)
end
