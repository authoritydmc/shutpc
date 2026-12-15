class Shutpc < Formula
  desc "Schedule shutdown, reboot, sleep, hibernate or keep-awake from the terminal"
  homepage "https://github.com/authoritydmc/shutpc"
  url "https://github.com/authoritydmc/shutpc/archive/refs/tags/v0.3.5.tar.gz"
  sha256 "9f90d72fa3992c0dcee5c89e1538d4711acee571b47751b45b39254d7b1629ad"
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
