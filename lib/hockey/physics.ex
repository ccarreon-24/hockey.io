defmodule Hockey.Physics do
  @moduledoc """
  Física determinista expresada como funciones puras sobre mapas y tuplas.
  No conoce procesos, sockets ni estado global.
  """

  @width 1000.0
  @height 600.0
  @wall 24.0
  @player_radius 26.0
  @puck_radius 15.0
  @goal_top 210.0
  @goal_bottom 390.0
  @player_acceleration 1_650.0
  @player_max_speed 330.0
  @player_drag 0.86
  @puck_drag 0.993
  @kick_speed 720.0
  @kick_range 30.0
  @restitution 0.28
  @corner_radius 75.0


  def dimensions, do: %{width: @width, height: @height, wall: @wall}

  def spawn_position(1), do: {250.0, 180.0}
  def spawn_position(2), do: {750.0, 180.0}
  def spawn_position(3), do: {250.0, 420.0}
  def spawn_position(4), do: {750.0, 420.0}


  def step(game, dt) when is_number(dt) and dt > 0 do
    players =
      game.players
      |> move_players(game.inputs, dt)
      |> resolve_player_pairs()

    kicked_puck =
      game.puck
      |> move_puck(dt)
      |> collide_with_players(players)
      |> apply_kicks(players, game.inputs, game.kick_cooldowns)

    kicked_by = Map.get(kicked_puck, :kicked_by)
    puck = kicked_puck |> collide_with_walls() |> Map.delete(:kicked_by)

    cooldowns =
      Map.new(game.kick_cooldowns, fn {id, value} -> {id, max(value - dt, 0.0)} end)

    %{
      game
      | players: players,
        puck: puck,
        kick_cooldowns: update_kick_cooldowns(cooldowns, kicked_by)
    }
  end

  def goal_side(%{pos: {x, y}}) when y >= @goal_top and y <= @goal_bottom do
    cond do
      x < -@puck_radius -> :red
      x > @width + @puck_radius -> :blue
      true -> nil
    end
  end

  def goal_side(_), do: nil

  def reset_objects(game) do
    players =
      Map.new(game.players, fn {id, player} ->
        {id, %{player | pos: spawn_position(id), vel: {0.0, 0.0}}}
      end)

    %{game | players: players, puck: %{pos: {@width / 2, @height / 2}, vel: {0.0, 0.0}}}
  end


  defp move_players(players, inputs, dt) do
    Map.new(players, fn {id, player} ->
      input = Map.get(inputs, id, %{})
      dx = bool(input[:right]) - bool(input[:left])
      dy = bool(input[:down]) - bool(input[:up])
      {nx, ny} = normalize({dx, dy})
      {vx, vy} = player.vel

      velocity =
        {vx * @player_drag + nx * @player_acceleration * dt,
         vy * @player_drag + ny * @player_acceleration * dt}
        |> limit(@player_max_speed)

      {next_x, next_y} = add(player.pos, scale(velocity, dt))

      rect_pos =
        {clamp(next_x, @wall + @player_radius, @width - @wall - @player_radius),
         clamp(next_y, @wall + @player_radius, @height - @wall - @player_radius)}

      {position, final_vel} = collide_rounded_corner(rect_pos, velocity, @player_radius, 0.0)

      {id, %{player | pos: position, vel: final_vel}}
    end)
  end




  defp move_puck(puck, dt) do
    velocity = scale(puck.vel, :math.pow(@puck_drag, dt * 60.0))
    %{puck | pos: add(puck.pos, scale(velocity, dt)), vel: velocity}
  end

  defp resolve_player_pairs(players) do
    ids = Map.keys(players) |> Enum.sort()

    for(a <- ids, b <- ids, a < b, do: {a, b})
    |> Enum.reduce(players, fn {a, b}, acc ->
      p1 = acc[a]
      p2 = acc[b]
      {next1, next2} = resolve_equal_circles(p1, p2, @player_radius * 2)
      acc |> Map.put(a, next1) |> Map.put(b, next2)
    end)
  end

  defp resolve_equal_circles(a, b, min_distance) do
    delta = sub(b.pos, a.pos)
    distance = magnitude(delta)

    if distance < min_distance do
      normal = if distance < 0.001, do: {1.0, 0.0}, else: scale(delta, 1.0 / distance)
      overlap = min_distance - max(distance, 0.001)
      a_pos = sub(a.pos, scale(normal, overlap / 2))
      b_pos = add(b.pos, scale(normal, overlap / 2))
      relative = dot(sub(b.vel, a.vel), normal)

      if relative < 0 do
        impulse = scale(normal, -relative * @restitution)
        {%{a | pos: a_pos, vel: sub(a.vel, impulse)}, %{b | pos: b_pos, vel: add(b.vel, impulse)}}
      else
        {%{a | pos: a_pos}, %{b | pos: b_pos}}
      end
    else
      {a, b}
    end
  end

  defp collide_with_players(puck, players) do
    Enum.reduce(players, puck, fn {_id, player}, current ->
      delta = sub(current.pos, player.pos)
      distance = magnitude(delta)
      min_distance = @player_radius + @puck_radius

      if distance < min_distance do
        normal = if distance < 0.001, do: {1.0, 0.0}, else: scale(delta, 1.0 / distance)
        position = add(player.pos, scale(normal, min_distance))
        relative = dot(sub(current.vel, player.vel), normal)

        velocity =
          if relative < 0,
            do: add(current.vel, scale(normal, -(1.0 + @restitution) * relative)),
            else: current.vel

        %{current | pos: position, vel: add(velocity, scale(player.vel, 0.04))}
      else
        current
      end
    end)
  end

  defp apply_kicks(puck, players, inputs, cooldowns) do
    Enum.reduce(players, puck, fn {id, player}, current ->
      close? = distance(player.pos, current.pos) <= @player_radius + @puck_radius + @kick_range
      ready? = Map.get(cooldowns, id, 0.0) <= 0.0

      if inputs[id][:kick] == true and close? and ready? do
        direction = kick_direction(player, current, inputs[id])

        current
        |> Map.put(:vel, add(scale(direction, @kick_speed), scale(player.vel, 0.35)))
        |> Map.put(:kicked_by, id)
      else
        current
      end
    end)
  end

  defp update_kick_cooldowns(cooldowns, id) when is_integer(id) do
    Map.put(cooldowns, id, 0.32)
  end

  defp update_kick_cooldowns(cooldowns, _), do: cooldowns

  defp kick_direction(player, puck, input) do
    toward_puck = normalize(sub(puck.pos, player.pos))

    input_direction =
      normalize({bool(input[:right]) - bool(input[:left]), bool(input[:down]) - bool(input[:up])})

    direction =
      if input_direction == {0.0, 0.0},
        do: toward_puck,
        else: normalize(add(scale(toward_puck, 0.65), scale(input_direction, 0.35)))

    if direction == {0.0, 0.0}, do: {1.0, 0.0}, else: direction
  end

  defp collide_with_walls(puck) do
    %{pos: {x, y}, vel: {vx, vy}} = puck
    in_goal_mouth? = y >= @goal_top and y <= @goal_bottom

    {x, vx} =
      cond do
        not in_goal_mouth? and x < @wall + @puck_radius ->
          {@wall + @puck_radius, abs(vx) * @restitution}

        not in_goal_mouth? and x > @width - @wall - @puck_radius ->
          {@width - @wall - @puck_radius, -abs(vx) * @restitution}

        true ->
          {x, vx}
      end

    {y, vy} =
      cond do
        y < @wall + @puck_radius ->
          {@wall + @puck_radius, abs(vy) * @restitution}

        y > @height - @wall - @puck_radius ->
          {@height - @wall - @puck_radius, -abs(vy) * @restitution}

        true ->
          {y, vy}
      end

    {pos, vel} = collide_rounded_corner({x, y}, {vx, vy}, @puck_radius, @restitution)
    %{puck | pos: pos, vel: vel}
  end


  defp collide_rounded_corner({x, y}, {vx, vy}, radius, restitution) do
    left_arc = @wall + @corner_radius
    right_arc = @width - @wall - @corner_radius
    top_arc = @wall + @corner_radius
    bottom_arc = @height - @wall - @corner_radius

    corner =
      cond do
        x < left_arc and y < top_arc -> {left_arc, top_arc}
        x > right_arc and y < top_arc -> {right_arc, top_arc}
        x < left_arc and y > bottom_arc -> {left_arc, bottom_arc}
        x > right_arc and y > bottom_arc -> {right_arc, bottom_arc}
        true -> nil
      end

    case corner do
      nil ->
        {{x, y}, {vx, vy}}

      {cx, cy} ->
        dx = x - cx
        dy = y - cy
        dist = :math.sqrt(dx * dx + dy * dy)
        max_dist = @corner_radius - radius

        if dist > max_dist do
          {nx, ny} = if dist < 0.0001, do: {1.0, 0.0}, else: {dx / dist, dy / dist}
          clamped_pos = {cx + nx * max_dist, cy + ny * max_dist}
          vn = vx * nx + vy * ny

          new_vel =
            if vn > 0 do
              {vx - (1.0 + restitution) * vn * nx, vy - (1.0 + restitution) * vn * ny}
            else
              {vx, vy}
            end

          {clamped_pos, new_vel}
        else
          {{x, y}, {vx, vy}}
        end
    end
  end

  defp bool(true), do: 1.0
  defp bool(_), do: 0.0
  defp add({ax, ay}, {bx, by}), do: {ax + bx, ay + by}
  defp sub({ax, ay}, {bx, by}), do: {ax - bx, ay - by}
  defp scale({x, y}, value), do: {x * value, y * value}
  defp dot({ax, ay}, {bx, by}), do: ax * bx + ay * by
  defp magnitude(vector), do: :math.sqrt(dot(vector, vector))
  defp distance(a, b), do: magnitude(sub(a, b))
  defp clamp(value, minimum, maximum), do: min(max(value, minimum), maximum)

  defp normalize(vector) do
    case magnitude(vector) do
      value when value < 0.0001 -> {0.0, 0.0}
      value -> scale(vector, 1.0 / value)
    end
  end

  defp limit(vector, maximum) do
    case magnitude(vector) do
      value when value > maximum -> scale(vector, maximum / value)
      _ -> vector
    end
  end
end
