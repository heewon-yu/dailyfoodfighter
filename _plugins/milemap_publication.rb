# frozen_string_literal: true

require "open3"

# Cloudflare builds a complete immutable site version. Render the route pages
# before Jekyll reads the candidate tree, even when the collector only pushed
# the data files. Local and GitHub Pages builds retain their default behavior.
Jekyll::Hooks.register :site, :after_init do |site|
  next unless ENV["CF_PAGES"] == "1" || ENV["MILEMAP_PAGES_PREFLIGHT"] == "1"

  root = File.expand_path(site.source)
  commands = [
    ["generate_air_route_pages.py"],
    ["verify_air_route_pages.py"],
    ["check_milemap_publication.py", "--local-routes"]
  ]
  commands.each do |script, *flags|
    output, status = Open3.capture2e(
      "python3", File.join(root, "scripts", script), *flags, chdir: root
    )
    Jekyll.logger.info("MileMap:", "#{script}\n#{output.rstrip}")
    unless status.success?
      raise Jekyll::Errors::FatalException, "MileMap publication validation failed: #{script}"
    end
  rescue Errno::ENOENT
    raise Jekyll::Errors::FatalException, "MileMap build requires python3"
  end
end
