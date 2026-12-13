# frozen_string_literal: true

require "digest"

# The shared stylesheet is immutable at the CDN. Keep its cache key until its bytes change.
class SharedCssFingerprint < Jekyll::Generator
  def generate(site)
    path = File.join(site.source, "assets/css/style.css")
    site.data["seo_shared_css_version"] = Digest::SHA256.file(path).hexdigest[0, 16]
  end
end
