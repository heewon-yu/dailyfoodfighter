# frozen_string_literal: true

require "digest"

# The site includes both Jekyll layouts and static/generated service pages.
# Attach the same small typography sheet at build time without editing outputs
# maintained by the route builders, benefits app bundle, or collectors.
module EverydaySiteTypography
  SERVICE = %r{\A(?:air|hotel|card|cal|map|macro|benefits|blog|about|contact|editorial-policy|privacy)/}
  GAME_INFO = %r{\Agames/(?:index\.html|300-seconds/privacy\.html|scalping-king/(?:privacy|delete-account)/index\.html)\z}
  TOP_LEVEL = %w[index.html 404.html offline.html].freeze

  def self.apply(site)
    stylesheet = "assets/css/site-typography.css"
    version = Digest::SHA256.file(File.join(site.source, stylesheet)).hexdigest[0, 16]
    href = "#{site.baseurl}/#{stylesheet}?v=#{version}"
    Dir.glob(File.join(site.dest, "**", "*.html")).each do |absolute|
      path = absolute.delete_prefix("#{site.dest}/")
      next unless TOP_LEVEL.include?(path) || SERVICE.match?(path) || GAME_INFO.match?(path)
      # Use the root benefits app shell, not assembled package copies.
      next if path.start_with?("benefits/app/")

      doc = File.read(absolute, encoding: "UTF-8")
      next unless doc.match?(/<body\b/i) && doc.match?(%r{</head>}i)
      next if doc.match?(/http-equiv=["']refresh["']/i) || doc.include?("data-dff-typography")

      doc.sub!(/<html(?=[\s>])/i) { |tag| "#{tag} data-dff-typography" }
      doc.sub!(%r{</head>}i) { |tag| "<link rel=\"stylesheet\" href=\"#{href}\">\n#{tag}" }
      File.write(absolute, doc, encoding: "UTF-8")
    end
  end
end

Jekyll::Hooks.register :site, :post_write do |site|
  EverydaySiteTypography.apply(site)
end
