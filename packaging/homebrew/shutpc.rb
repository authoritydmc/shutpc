class Shutpc < Formula
  desc "Schedule shutdown, reboot, sleep, hibernate or keep-awake from the terminal"
  homepage "https://github.com/authoritydmc/shutpc"
  url "https://github.com/authoritydmc/shutpc/archive/refs/tags/v0.3.6.tar.gz"
  sha256 "d624c796a0a35299576b8095e6d614e61f80581a2ed128723c6712d08edfabc5"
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
