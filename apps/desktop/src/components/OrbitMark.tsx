type OrbitMarkProps = {
  size?: number;
};

export function OrbitMark({ size = 40 }: OrbitMarkProps) {
  return <img src="/orbit-save.svg" width={size} height={size} alt="Orbit Save" />;
}
