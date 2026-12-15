class Shutpc < Formula
  desc "Schedule shutdown, reboot, sleep, hibernate or keep-awake from the terminal"
  homepage "https://github.com/authoritydmc/shutpc"
  url "https://github.com/authoritydmc/shutpc/archive/refs/tags/v0.3.4.tar.gz"
  sha256 "e6ac6c6f483cbae1cd6b01468fcad4ebb1fd7378f4ea769b9e1b0ac06e9e4dcd"
  license "MIT"

  depends_on "rust" => :build

  def install
    cd "rust" do
      system "cargo", "install", *std_cargo_args
    end
  end

  test do
    assert_match "shutpc #{version}", shell_output("#{bin}/shutpc --version")
    assert_match "keep awake for 2h", shell_output("#{bin}/shutpc awake --in 2h --dry-run")
  end
end
