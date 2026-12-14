class Shutpc < Formula
  desc "Schedule shutdown, reboot, sleep, hibernate or keep-awake from the terminal"
  homepage "https://github.com/authoritydmc/shutpc"
  url "https://github.com/authoritydmc/shutpc/archive/refs/tags/v0.3.3.tar.gz"
  sha256 "d724d80efe6598976e6f754e3b1f7b65a62044e8f83b032415b350541bf439c2"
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
